"""Dates and times in the grid, against the text Excel shows for the same serial and format.

Each case is a serial number as the file stores it, so the whole reading is covered:
openpyxl's choice of a Python type (datetime, time, timedelta) and the text made of it.
"""

from __future__ import annotations

import io
import re
import time as clock
import zipfile
from datetime import datetime, time

import pytest

pytest.importorskip("openpyxl")

from openpyxl import Workbook  # noqa: E402
from openpyxl.utils.datetime import CALENDAR_MAC_1904  # noqa: E402

from langchain_canvas.xlsx_dates import format_moment  # noqa: E402
from langchain_canvas.xlsx_import import xlsx_sheets_and_charts, xlsx_to_sheets  # noqa: E402

DAY = 45873  # 2025-08-04, a Monday
AT_1305 = DAY + (13 * 3600 + 5 * 60 + 9) / 86400  # 13:05:09
MORNING = DAY + (9 * 3600 + 7 * 60) / 86400  # 09:07


def _workbook(value: object, fmt: str) -> Workbook:
    wb = Workbook()
    wb.active["A1"] = value
    wb.active["A1"].number_format = fmt
    return wb


def _bytes(wb: Workbook) -> bytes:
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def _cell(data: bytes, *, read_only: bool = True) -> dict:
    parsed, _ = xlsx_sheets_and_charts(data, read_only=read_only)
    return parsed["sheets"][0]["celldata"][0]["v"]


def _shown(value: object, fmt: str) -> str:
    data = _bytes(_workbook(value, fmt))
    text = _cell(data)["m"]
    assert _cell(data, read_only=False)["m"] == text
    return text


@pytest.mark.parametrize(
    ("serial", "fmt", "text"),
    [
        # m is a minute after an hour or before a second, else a month
        (AT_1305, "hh:mm", "13:05"),
        (AT_1305, "h:mm:ss", "13:05:09"),
        (AT_1305, "yyyy-mm-dd hh:mm", "2025-08-04 13:05"),
        (AT_1305, "m/d/yy h:mm", "8/4/25 13:05"),
        (AT_1305, "hh:mm mm/dd", "13:05 08/04"),
        (AT_1305, "mm:ss", "05:09"),
        (AT_1305, "h:m", "13:5"),
        (AT_1305, 'h"시" m"분"', "13시 5분"),
        (AT_1305, "YYYY-MM-DD HH:MM", "2025-08-04 13:05"),
        # twelve-hour clock
        (AT_1305, "h:mm AM/PM", "1:05 PM"),
        (MORNING, "hh:mm am/pm", "09:07 AM"),
        (DAY, "h:mm AM/PM", "12:00 AM"),
        (DAY + 0.5, "h:mm A/P", "12:00 P"),
        (AT_1305, "[$-412]AM/PM h:mm", "오후 1:05"),
        (MORNING, "[$-411]AM/PM h:mm", "午前 9:07"),
        # a time with no date
        (0.545138888888889, "h:mm", "13:05"),
        (0.545138888888889, "h:mm:ss", "13:05:00"),
        (0, "h:mm", "0:00"),
        (0.5, "yyyy-mm-dd h:mm", "1900-01-00 12:00"),
        # a date with no time
        (DAY, "yyyy-mm-dd", "2025-08-04"),
        (DAY, "yyyy-mm-dd;@", "2025-08-04"),
        (DAY, "d-mmm-yy", "4-Aug-25"),
        (DAY, "mmmmm", "A"),
        # hours, minutes and seconds past their limit
        (26 / 24, "[h]:mm", "26:00"),
        (26.5 / 24, "[hh]:mm:ss", "26:30:00"),
        (2.5 / 24, "[hh]:mm", "02:30"),
        (100 + 1 / 24, "[h]:mm", "2401:00"),
        (0.5 / 24, "[h]:mm", "0:30"),
        (90 / 1440, "[mm]:ss", "90:00"),
        (90 / 86400, "[ss]", "90"),
        (26 / 24, '[h]"시간" mm"분"', "26시간 00분"),
        (AT_1305, "[h]:mm", "1100965:05"),
        # seconds: a fraction is shown or rounded, never carried past what is shown
        (0.5 + 5.25 / 86400, "mm:ss.0", "00:05.3"),
        (0.5 + 5.25 / 86400, "mm:ss.00", "00:05.25"),
        (0.5 + 59.6 / 86400, "h:mm:ss", "12:01:00"),
        (0.5 + 59 / 86400, "h:mm", "12:00"),
        # a date alone is the day itself, however close midnight is
        (45873.999995370374, "yyyy-mm-dd", "2025-08-04"),
        (45873.999995370374, "[$-412]dddd", "월요일"),
        (45873.999995370374, "yyyy-mm-dd h:mm:ss", "2025-08-05 0:00:00"),
        # hours have no last day
        (3000000, "[h]:mm", "72000000:00"),
        (2958466, "[h]:mm", "71003184:00"),
        (2958466.5, "[mm]:ss", "4260191760:00"),
        # literals
        (DAY, 'yyyy"년 "m"월 "d"일"', "2025년 8월 4일"),
        (DAY, 'yyyy"-day-"dd', "2025-day-04"),
        (DAY, "yyyy\\-mm\\-dd", "2025-08-04"),
        (AT_1305, "h\\h mm\\m", "13h 05m"),
        (DAY, "yyyy/mm/dd_)", "2025/08/04 "),
        (DAY, "[Red]yyyy-mm-dd", "2025-08-04"),
        # day names
        (DAY, "dddd", "Monday"),
        (DAY, "ddd, d mmm yyyy", "Mon, 4 Aug 2025"),
        (DAY, "[$-409]dddd", "Monday"),
        (DAY, "[$-412]dddd", "월요일"),
        (DAY, "[$-412]ddd", "월"),
        (DAY, "[$-411]dddd", "月曜日"),
        (DAY, "[$-ja-JP]ddd", "月"),
        (DAY, "[$-ko-KR]yyyy-mm-dd dddd", "2025-08-04 월요일"),
        (DAY + 6, '[$-412]yyyy"년" m"월" d"일" dddd', "2025년 8월 10일 일요일"),
        (DAY, "yyyy-mm-dd[$-412](aaa)", "2025-08-04(월)"),
        (DAY, "[$-412]aaaa", "월요일"),
        (DAY, "[$-F800]dddd, mmmm dd, yyyy", "Monday, August 04, 2025"),
    ],
)
def test_the_grid_shows_what_excel_shows(serial: float, fmt: str, text: str) -> None:
    assert _shown(serial, fmt) == text


def _with_cached_value(data: bytes, cached: float) -> bytes:
    """The workbook with a result stored for its formula, as Excel saves it."""
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as src, zipfile.ZipFile(out, "w") as dst:
        for item in src.infolist():
            part = src.read(item)
            if item.filename == "xl/worksheets/sheet1.xml":
                part = re.sub(rb"</f><v\s*/?>(</v>)?", f"</f><v>{cached}</v>".encode(), part)
            dst.writestr(item, part)
    return out.getvalue()


@pytest.mark.parametrize(
    ("cached", "fmt", "text"),
    [(AT_1305, "yyyy-mm-dd hh:mm", "2025-08-04 13:05"), (26 / 24, "[h]:mm", "26:00")],
)
def test_a_formula_shows_its_result_in_its_own_format(cached: float, fmt: str, text: str) -> None:
    data = _with_cached_value(_bytes(_workbook("=B1+C1", fmt)), cached)

    cell = _cell(data)

    assert (cell["f"], cell["m"]) == ("=B1+C1", text)


def test_a_workbook_that_counts_from_1904() -> None:
    wb = Workbook()
    wb.epoch = CALENDAR_MAC_1904
    wb.active["A1"] = datetime(2025, 8, 4, 13, 5)
    wb.active["A1"].number_format = "yyyy-mm-dd hh:mm"

    assert _cell(_bytes(wb))["m"] == "2025-08-04 13:05"


@pytest.mark.parametrize("value", [time(13, 5), datetime(2025, 8, 4, 13, 5)])
def test_a_time_cell_is_typed_like_a_date(value: object) -> None:
    cell = _cell(_bytes(_workbook(value, "h:mm")), read_only=False)

    assert (cell["v"], cell["m"]) == ("13:05", "13:05")
    assert cell["ct"] == {"fa": "h:mm", "t": "d"}


def _raw(cells: list[tuple[str, str]], *, epoch: datetime | None = None) -> bytes:
    """A workbook of (value as the file stores it, format) rows, past what openpyxl writes."""
    wb = Workbook()
    if epoch:
        wb.epoch = epoch
    for row, (_, fmt) in enumerate(cells, start=1):
        wb.active.cell(row, 1, 7).number_format = fmt
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(_bytes(wb))) as src, zipfile.ZipFile(out, "w") as dst:
        for item in src.infolist():
            part = src.read(item)
            if item.filename == "xl/worksheets/sheet1.xml":
                for value, _ in cells:
                    part = part.replace(b"<v>7</v>", f"<v>{value}</v>".encode(), 1)
            dst.writestr(item, part)
    return out.getvalue()


@pytest.mark.parametrize(
    ("serial", "text"),
    [("2958465", "71003160:00"), ("2958465.5", "71003172:00"), ("-3000000", "-72000000:00")],
)
def test_hours_have_no_last_day_in_a_1904_workbook(serial: str, text: str) -> None:
    assert _cell(_raw([(serial, "[h]:mm")], epoch=CALENDAR_MAC_1904))["m"] == text


def test_a_day_past_the_calendar_shows_its_number() -> None:
    assert _cell(_raw([("3000000", "yyyy [h]:mm")]))["m"] == "3000000"


@pytest.mark.parametrize("read_only", [True, False])
@pytest.mark.parametrize("epoch", [None, CALENDAR_MAC_1904], ids=["1900", "1904"])
def test_no_value_breaks_the_reader(epoch: datetime | None, read_only: bool) -> None:
    values = ["0", "-1", "-0.5", "60", "2958465.9999999", "2958466", "3000000", "-3000000",
              "999999999", "999999999.9999999", "-999999999", "1e15", "-1e15", "1e300", "1e999",
              "-1e999", "1" + "0" * 400]
    formats = ["General", "yyyy-mm-dd", "h:mm", "[h]:mm", "[ss].000", "yyyy [h]:mm", "[$-412]aaaa",
               "0", "#,##0,,", "0.0%", "0,%", "#,##0;[Red]-#,##0", '0"x"', "0.00E+00",
               "[<1]h:mm;[h]:mm"]
    cells = [(value, fmt) for value in values for fmt in formats]

    parsed, _ = xlsx_sheets_and_charts(_raw(cells, epoch=epoch), read_only=read_only)

    assert len(parsed["sheets"][0]["celldata"]) == len(cells)


@pytest.mark.parametrize("unit", ["[$", "[", '"', "\\", "[$-", "_", "h[", '"[$'])
def test_a_format_longer_than_excel_allows_is_not_read(unit: str) -> None:
    fmt = unit * 20_000
    data = _raw([("1234.5", f"0{fmt}"), ("45873", f"yyyy{fmt}")])
    plain = _raw([("1234.5", "General"), ("45873", "yyyy-mm-dd")])

    def seconds(book: bytes, read_only: bool) -> float:
        start = clock.perf_counter()
        parsed, _ = xlsx_sheets_and_charts(book, read_only=read_only)
        text = parsed["sheets"][0]["celldata"][0]["v"]["m"]
        # openpyxl reads the number as a date when the format holds an ``h``.
        assert text == ("1903-05-18" if unit == "h[" and book is data else "1234.5")
        return clock.perf_counter() - start

    for read_only in (True, False):
        assert seconds(data, read_only) < seconds(plain, read_only) + 2


def test_a_date_with_no_format_of_its_own_reads_in_iso_order() -> None:
    assert format_moment(datetime(2025, 8, 4, 13, 5), "General") == "2025-08-04"


def test_the_longest_format_excel_allows_is_read() -> None:
    literal = "x" * (255 - len('yyyy""'))
    assert _shown(DAY, f'yyyy"{literal}"') == f"2025{literal}"


def test_the_last_moment_excel_knows_does_not_break_the_reader() -> None:
    assert _shown(2958465.9999999, "yyyy-mm-dd h:mm:ss").startswith("9999-12-31")


def test_hours_over_a_day_read_as_hours_in_the_rows() -> None:
    wb = Workbook()
    wb.active.append(["spent"])
    wb.active.append([26.5 / 24])
    wb.active["A2"].number_format = "[h]:mm"

    assert xlsx_to_sheets(_bytes(wb))["rows"] == [{"spent": "26:30:00"}]


@pytest.mark.parametrize(
    ("value", "fmt", "text"),
    [
        (1234567, "#,##0,", "1,235"),
        (1234500, "#,##0,", "1,235"),
        (-1234567, "#,##0,", "-1,235"),
        (1234567890, "#,##0,,", "1,235"),
        (1234567, "0.0,", "1234.6"),
        (1234567, "#,##0.0,,", "1.2"),
        (1234567, '#,##0,"천원"', "1,235천원"),
        (12345678, '0.0,,"M"', "12.3M"),
        (-1234567, "#,##0,;[Red]\\(#,##0,\\)", "(1,235)"),
        (1234567, "$#,##0,", "$1,235"),
        (1234567, "#,##0", "1,234,567"),
        # Excel rounds a half away from zero
        (1234.5, "#,##0", "1,235"),
        (2.5, "0", "3"),
        (-2.5, "0", "-3"),
        (1.005, "0.00", "1.01"),
        (0.125, "0%", "13%"),
        (0.125, "0,%", "0%"),
        (1234.5, "0,%", "123%"),
        (1e300, "0", "1" + "0" * 300),
    ],
)
def test_a_number_is_scaled_and_rounded_like_excel(value: float, fmt: str, text: str) -> None:
    assert _cell(_bytes(_workbook(value, fmt)))["m"] == text

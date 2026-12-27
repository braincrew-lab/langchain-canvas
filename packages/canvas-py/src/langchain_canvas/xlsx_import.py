"""Rich ``.xlsx`` -> Fortune-sheet import — the twin of
``canvas-react/src/io/xlsx.ts``.

The browser reads an uploaded workbook with exceljs; this reads the same
bytes with openpyxl and must land on the same sheets, or a table a person
dragged in and a table an agent built stop looking alike.
``tests/test_xlsx_parity.py`` holds both to one golden file.

The plain ``{columns, rows}`` shape throws away everything that makes a real
spreadsheet look like one — fonts, colours, fills, number formats, merged
cells, column widths, and every sheet after the first. This builds Fortune's
native sheet model instead and *also* returns a flat columns/rows view of the
first sheet for export and fallback.
"""

from __future__ import annotations

import base64
import io
import math
import re
from bisect import bisect_left
from datetime import date, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal, localcontext
from types import SimpleNamespace
from typing import Any

from .xlsx_dates import MAX_FORMAT_LENGTH, format_moment, is_day_name_format

#: Excel's default (Office) theme palette, indexed as the file reports it.
#: Real spreadsheets colour most cells by theme index + tint rather than a
#: literal ARGB, so resolving these is what brings a file's colours across.
THEME_PALETTE = [
    "FFFFFF", "000000", "E7E6E6", "44546A",  # lt1, dk1, lt2, dk2
    "4472C4", "ED7D31", "A5A5A5", "FFC000",  # accent 1-4
    "5B9BD5", "70AD47", "0563C1", "954F72",  # accent 5-6, hlink, followed-hlink
]

# Legacy indexed colour palette (BIFF8). Many real files still colour cells by
# a palette index rather than ARGB/theme, so without this those colours vanish.
INDEXED_PALETTE: dict[int, str] = {
    0: "000000", 1: "FFFFFF", 2: "FF0000", 3: "00FF00", 4: "0000FF", 5: "FFFF00",
    6: "FF00FF", 7: "00FFFF", 8: "000000", 9: "FFFFFF", 10: "FF0000", 11: "00FF00",
    12: "0000FF", 13: "FFFF00", 14: "FF00FF", 15: "00FFFF", 16: "800000", 17: "008000",
    18: "000080", 19: "808000", 20: "800080", 21: "008080", 22: "C0C0C0", 23: "808080",
    24: "9999FF", 25: "993366", 26: "FFFFCC", 27: "CCFFFF", 28: "660066", 29: "FF8080",
    30: "0066CC", 31: "CCCCFF", 32: "000080", 33: "FF00FF", 34: "FFFF00", 35: "00FFFF",
    36: "800080", 37: "800000", 38: "008080", 39: "0000FF", 40: "00CCFF", 41: "CCFFFF",
    42: "CCFFCC", 43: "FFFF99", 44: "99CCFF", 45: "FF99CC", 46: "CC99FF", 47: "FFCC99",
    48: "3366FF", 49: "33CCCC", 50: "99CC00", 51: "FFCC00", 52: "FF9900", 53: "FF6600",
    54: "666699", 55: "969696", 56: "003366", 57: "339966", 58: "003300", 59: "333300",
    60: "993300", 61: "993366", 62: "333399", 63: "333333",
}

_H_ALIGN = {"center": 0, "left": 1, "right": 2}
# openpyxl says "center" where exceljs says "middle" for the vertical axis.
_V_ALIGN = {"center": 0, "middle": 0, "top": 1, "bottom": 2}

#: Border style name -> Fortune-sheet border style number.
_BORDER_STYLE = {
    "hair": 2, "thin": 1, "dotted": 3, "dashDot": 5, "dashDotDot": 6, "dashed": 4,
    "mediumDashed": 9, "mediumDashDot": 10, "mediumDashDotDot": 11, "slantDashDot": 12,
    "medium": 8, "double": 7, "thick": 13,
}

_EMU_PER_PX = 9525
_DEFAULT_COL_PX = 73  # Fortune's default column width / row height, used to
_DEFAULT_ROW_PX = 19  # place an image anchored to a cell with no explicit size
_MAX_COLUMN_INDEX = 16383  # Excel's last column (XFD) and row, 0-based; an anchor
_MAX_ROW_INDEX = 1048575  # past them is cut back so one cannot cost a whole sheet of math
_MAX_BOXED_ANCHORS = 500  # pictures and charts a read-only preview places per workbook

_ESCAPED = re.compile(r"\\(.)")
_QUOTED = re.compile(r'"[^"]*"')
_MOMENTS = (date, time, timedelta)  # a datetime is a date


def _format_code(cell: Any) -> str:
    """A cell's number format as the file writes it; one longer than Excel allows is none."""
    code = cell.number_format or ""
    return code if len(code) <= MAX_FORMAT_LENGTH else "General"


def _number_format(cell: Any) -> str:
    """A cell's number format with its escapes taken out.

    A file writes ``yyyy\\-mm\\-dd`` and ``\\$#,##0``; the backslash marks the
    next character as literal. The browser's reader drops those marks and
    openpyxl keeps them, so drop them here or every escaped format reads
    differently on the two sides.
    """
    return _ESCAPED.sub(r"\1", _format_code(cell))


def _round(value: float) -> int:
    """Round half away from zero the way the browser does — Python's own
    ``round`` breaks ties to even, which puts the two twins one pixel apart."""
    return math.floor(value + 0.5)


def _tint_channel(channel: int, tint: float) -> int:
    """Apply an Excel tint (-1..1) to one 0-255 channel: <0 darkens, >0 lightens."""
    value = channel * (1 + tint) if tint < 0 else channel * (1 - tint) + 255 * tint
    return max(0, min(255, _round(value)))


def _to_hex(color: Any) -> str | None:
    """A colour (ARGB, theme index + tint, or legacy indexed) as CSS ``#RRGGBB``."""
    if color is None:
        return None
    kind = getattr(color, "type", None)
    hex_value: str | None = None
    if kind == "rgb":
        raw = getattr(color, "rgb", None)
        if isinstance(raw, str):
            hex_value = raw[2:] if len(raw) == 8 else raw
    elif kind == "theme":
        index = getattr(color, "theme", None)
        if isinstance(index, int) and 0 <= index < len(THEME_PALETTE):
            hex_value = THEME_PALETTE[index]
    elif kind == "indexed":
        # 64/65 (system auto) intentionally absent
        hex_value = INDEXED_PALETTE.get(getattr(color, "indexed", -1))
    if not hex_value or not re.fullmatch(r"[0-9a-fA-F]{6}", hex_value):
        return None
    tint = getattr(color, "tint", 0) or 0
    if tint:
        number = int(hex_value, 16)
        red = _tint_channel((number >> 16) & 255, tint)
        green = _tint_channel((number >> 8) & 255, tint)
        blue = _tint_channel(number & 255, tint)
        hex_value = f"{(red << 16) | (green << 8) | blue:06x}"
    return f"#{hex_value}"


def _border_side(side: Any) -> dict[str, Any] | None:
    """One border side in Fortune's shape, or ``None`` if the cell has none."""
    style = getattr(side, "style", None)
    if not style:
        return None
    return {
        "style": _BORDER_STYLE.get(style, 1),
        "color": _to_hex(getattr(side, "color", None)) or "#000000",
    }


def _number(value: float) -> Any:
    """A float that is whole reads as an integer, the way JavaScript prints it."""
    return int(value) if isinstance(value, float) and value.is_integer() else value


def _display(value: Any) -> str:
    """Display text for a value."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (date, timedelta)):
        return format_moment(value, None)
    if isinstance(value, float):
        return _js_number(value)
    return str(value)


def _js_number(value: float) -> str:
    """A float printed the way JavaScript prints it: no trailing ``.0``."""
    if value != value or value in (float("inf"), float("-inf")):
        return str(value)
    if float(value).is_integer():
        return str(int(value))
    return repr(float(value))


def _format_number(value: float, num_fmt: str | None) -> str:
    """Render a number the way its Excel number format would — thousands
    separators, fixed decimals, percent, and a leading currency symbol. Not a
    full format engine, but it covers the everyday patterns so cells read like
    the source ("1,234.50", "15.6%", "$1,000") instead of a bare "1234.5".
    A comma after the last digit shows thousands ("#,##0,"), two show millions."""
    fmt = num_fmt if num_fmt and num_fmt != "General" else ""
    if not fmt:
        return _js_number(value)
    pattern = _QUOTED.sub("", fmt)
    found = re.search(r"\.([0#]+)", pattern)
    decimals = len(found.group(1)) if found else 0
    scale = re.search(r"[0#?](,+)(?![0#?,])", pattern)
    commas = len(scale.group(1)) if scale else 0
    if "%" in pattern:
        return _fixed(value, decimals, percent=True, commas=commas) + "%"
    thousands = re.search(r"[#0],[#0]", pattern) is not None
    out = _fixed(value, decimals, grouped=thousands, commas=commas)
    currency = re.search(r"[$₩€£¥]", fmt)
    if currency:
        symbol = currency.group(0)
        out = f"-{symbol}{out[1:]}" if value < 0 else f"{symbol}{out}"
    return out


def _fixed(
    value: float, decimals: int, *, grouped: bool = False, percent: bool = False, commas: int = 0
) -> str:
    """A number with fixed decimals, rounded as Excel does: from the 15 digits it keeps,
    a half away from zero. ``commas`` divides by a thousand each."""
    with localcontext() as context:
        context.rounding = ROUND_HALF_UP
        number = Decimal(f"{value:.15g}").scaleb((2 if percent else 0) - 3 * commas)
        return f"{number:{',' if grouped else ''}.{decimals}f}"


def _styled(cell: Any, default_style: Any) -> bool:
    """Whether the cell names a format of its own.

    exceljs reports no font, fill, alignment or number format for a cell that
    points at the workbook's default format; openpyxl resolves the default for
    every cell instead, so ask the question directly. Without this the twin
    would dress every plain cell in the default font and drift from the
    browser on the very first file.
    """
    style = getattr(cell, "_style", None)
    return style is not None and style != default_style


def _moment_text(cell: Any, moment: Any) -> str:
    """A date, time or duration as the cell's own format shows it."""
    return format_moment(moment, _format_code(cell), cell.parent.parent.epoch)


def _number_text(cell: Any, number: float, num_fmt: str | None) -> str:
    """A number as the cell's own format shows it, a day name among them."""
    if num_fmt and is_day_name_format(_format_code(cell)):
        from openpyxl.utils.datetime import from_excel  # type: ignore[import-untyped]

        try:
            return _moment_text(cell, from_excel(number, cell.parent.parent.epoch))
        except (OverflowError, ValueError):
            pass  # no such day
    try:
        return _format_number(float(number), num_fmt)
    except OverflowError:
        return str(number)  # a whole number past the float range, which Excel never writes


def _cell_value(cell: Any, cached: Any, styled: bool) -> dict[str, Any] | None:
    """A Fortune cell ``v`` object from one cell, carrying its style.
    Merges are handled by the caller, so this reads only the cell's own value."""
    raw = cell.value
    is_formula = isinstance(raw, str) and raw.startswith("=")
    result = cached if is_formula else raw
    num_fmt = _number_format(cell) if styled else None
    text = _display(result)
    if text == "" and not is_formula and not styled:
        return None

    v: dict[str, Any] = {"m": text}
    if is_formula:
        v["f"] = raw
        v["v"] = _display(result)
        if isinstance(result, (int, float)) and not isinstance(result, bool):
            v["m"] = _number_text(cell, result, num_fmt)
        elif isinstance(result, _MOMENTS):
            v["m"] = _moment_text(cell, result)
    elif isinstance(result, (int, float)) and not isinstance(result, bool):
        v["v"] = _number(result)
        # show "1,234.50"/"15.6%"/"$1,000", not "1234.5"
        v["m"] = _number_text(cell, result, num_fmt)
        v["ct"] = {"fa": num_fmt or "General", "t": "n"}
    elif isinstance(result, _MOMENTS):
        v["m"] = _moment_text(cell, result)
        v["v"] = v["m"]
        v["ct"] = {"fa": num_fmt or "yyyy-mm-dd", "t": "d"}
    else:
        v["v"] = text

    if not styled:
        return v

    font = cell.font
    if font.b:
        v["bl"] = 1
    if font.i:
        v["it"] = 1
    if font.u:
        v["un"] = 1
    if font.sz:
        v["fs"] = _number(font.sz)
    if font.name:
        v["ff"] = font.name
    font_colour = _to_hex(font.color)
    if font_colour:
        v["fc"] = font_colour

    # Solid fill -> background colour. The fill colour lives in `fgColor`; some
    # writers only populate `bgColor`, so fall back to it.
    fill = cell.fill
    if getattr(fill, "patternType", None) == "solid":
        background = _to_hex(fill.fgColor) or _to_hex(fill.bgColor)
        if background:
            v["bg"] = background
    alignment = cell.alignment
    if alignment.horizontal in _H_ALIGN:
        v["ht"] = _H_ALIGN[alignment.horizontal]
    if alignment.vertical in _V_ALIGN:
        v["vt"] = _V_ALIGN[alignment.vertical]
    if alignment.wrap_text:
        v["tb"] = "2"  # Fortune: 2 = wrap text
    return v


def _parse_merge(merged: Any) -> tuple[str, dict[str, int]]:
    """A merge range as Fortune's ``{r,c,rs,cs}`` (0-based) plus its key."""
    row, column = merged.min_row - 1, merged.min_col - 1
    return (
        f"{row}_{column}",
        {"r": row, "c": column,
         "rs": merged.max_row - merged.min_row + 1,
         "cs": merged.max_col - merged.min_col + 1},
    )


class _Axis:
    """Where each line (column or row) of a sheet starts, from its sized and folded lines only.

    A line is its size plus ``border``; a line the sheet did not size takes the default. Only
    the sorted sized and folded lines are kept, with running sums, so an offset costs two
    ``bisect`` calls however far down the sheet the line is.
    """

    def __init__(
        self, sizes: dict[int, int], default: int, border: int, folded: frozenset[int]
    ) -> None:
        self._line = default + border
        self._folded = sorted(i for i in folded if i >= 0)
        self._sized = sorted(i for i in sizes if i >= 0 and i not in folded)
        # _extra[k]: what the first k sized lines add over the default line
        self._extra = [0]
        for index in self._sized:
            self._extra.append(self._extra[-1] + sizes[index] - default)

    def offset(self, index: int) -> int:
        """Px from the sheet's edge to the start of line ``index``, folded lines left out."""
        if index <= 0:
            return 0
        shown = index - bisect_left(self._folded, index)
        return shown * self._line + self._extra[bisect_left(self._sized, index)]


class _SheetGeometry:
    """A sheet's column and row offsets, the geometry its grid draws with.

    Fortune lays each row out as its height plus a 1px border, and each column as
    its width plus 1px (core: ``rh_height += rowlen + 1``); ``border=1`` counts that.
    Pictures keep ``border=0`` because the TypeScript twin and its golden still do — the
    two readers move together when that drift is fixed. ``hidden`` holds the (rows,
    columns) a read-only grid folds away; they take no space, so a drawing below or
    right of them moves up or left with the grid.
    """

    def __init__(
        self,
        columnlen: dict[int, int],
        rowlen: dict[int, int],
        border: int = 0,
        hidden: tuple[frozenset[int], frozenset[int]] = (frozenset(), frozenset()),
    ) -> None:
        hidden_rows, hidden_columns = hidden
        self.columns = _Axis(columnlen, _DEFAULT_COL_PX, border, hidden_columns)
        self.rows = _Axis(rowlen, _DEFAULT_ROW_PX, border, hidden_rows)


class _AnchorBudget:
    """How many more anchors a workbook may place; a drawing past it is left unplaced."""

    def __init__(self, limit: float) -> None:
        self._left = limit

    def take(self) -> bool:
        if self._left <= 0:
            return False
        self._left -= 1
        return True


def _cell_index(value: Any, last: int) -> int:
    """An anchor's column or row held inside the sheet Excel allows."""
    return min(max(value or 0, 0), last)


def _anchor_box(anchor: Any, geometry: _SheetGeometry) -> dict[str, int] | None:
    """A drawing anchor as a Fortune px box (left/top/width/height), or None.

    Columns and rows the sheet did not size use Fortune's defaults, the same
    geometry the grid draws with, so a picture or chart lands where its
    anchor cell is on screen (see :class:`_SheetGeometry`). A column or row
    past Excel's last one is cut back to it.
    """
    start = getattr(anchor, "_from", None)
    if start is None:
        return None

    left = geometry.columns.offset(_cell_index(start.col, _MAX_COLUMN_INDEX)) + _round(
        (start.colOff or 0) / _EMU_PER_PX
    )
    top = geometry.rows.offset(_cell_index(start.row, _MAX_ROW_INDEX)) + _round(
        (start.rowOff or 0) / _EMU_PER_PX
    )
    extent = getattr(anchor, "ext", None)
    width = _round(extent.cx / _EMU_PER_PX) if extent else 0
    height = _round(extent.cy / _EMU_PER_PX) if extent else 0
    end = getattr(anchor, "to", None)
    if (not width or not height) and end is not None:
        # A two-cell anchor sizes the drawing by the span from start to end.
        width = geometry.columns.offset(_cell_index(end.col, _MAX_COLUMN_INDEX)) - left
        height = geometry.rows.offset(_cell_index(end.row, _MAX_ROW_INDEX)) - top
    return {
        "left": max(0, _round(left)),
        "top": max(0, _round(top)),
        "width": max(16, _round(width or 100)),
        "height": max(16, _round(height or 100)),
    }


def _sheet_images(
    worksheet: Any, geometry: _SheetGeometry, budget: _AnchorBudget
) -> list[dict[str, Any]]:
    """A worksheet's floating images as Fortune images (px position + data URL)."""
    placed = list(getattr(worksheet, "_images", []) or [])
    images: list[dict[str, Any]] = []
    for index, image in enumerate(placed):
        if not budget.take():
            break
        box = _anchor_box(getattr(image, "anchor", None), geometry)
        if box is None:
            continue
        try:
            blob = image._data()
        except Exception:  # noqa: BLE001 — an unreadable picture is not a reason to lose the sheet
            continue
        kind = (getattr(image, "format", None) or "png").lower()
        src = f"data:image/{kind};base64,{base64.b64encode(blob).decode('ascii')}"
        images.append({"id": f"img_{index}", "src": src, **box})
    return images


def _sheet_chart_boxes(
    worksheet: Any, geometry: _SheetGeometry, budget: _AnchorBudget
) -> tuple[list[dict[str, Any]], int]:
    """Where a worksheet's charts sit, as Fortune px boxes in anchor order, and how many
    charts have no box.

    The grid cannot draw a chart, so the host renders each one to a picture
    and places it here (see ``replay``); the boxes are ordered top to bottom,
    left to right. Each carries the chart's ``slot`` — its place in the worksheet's
    chart list, which is how the gallery finds the chart again. A chart with
    no anchor cell (a free-floating one) or past the workbook's anchor budget has no
    box and is counted instead.
    """
    boxes: list[dict[str, Any]] = []
    unboxed = 0
    for slot, chart in enumerate(list(getattr(worksheet, "_charts", []) or [])):
        box = _anchor_box(getattr(chart, "anchor", None), geometry) if budget.take() else None
        if box is None:
            unboxed += 1
        else:
            boxes.append({"slot": slot, "kind": "chart", **box})
    boxes.sort(key=lambda box: (box["top"], box["left"]))
    return boxes, unboxed


_UNSUPPORTED_KINDS = ("chartex", "group_chart", "choice_chart")
#: The drawing relationship type, matched whole as openpyxl matches it when it reads a
#: worksheet's drawings: a relationship of any other type gives openpyxl no charts.
_DRAWING_RELATIONSHIP = (
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing"
)


def _drawing_targets(worksheet: Any) -> list[str]:
    """The drawing parts openpyxl read for a worksheet it loaded, in its own order.

    Raises :class:`AttributeError` when this openpyxl keeps no relationships on the sheet.
    """
    return [rel.target for rel in worksheet._rels.find(_DRAWING_RELATIONSHIP) if rel.target]


def _unsupported_chart_objects(
    data: bytes, worksheets: list[Any]
) -> tuple[dict[int, list[Any]], bool]:
    """Charts openpyxl cannot read, by worksheet: Excel 2016+ charts and charts inside a
    group or an ``mc:Choice``. A hidden one, or one in a hidden group, is left out. A
    drawing that cannot be read gives none: the grid does not depend on it.

    The drawings read are the ones openpyxl resolved for each of ``worksheets`` (the
    worksheets it loaded), so a chart lands on openpyxl's own worksheet number however
    the package is put together. The flag is False when the reader stopped at one of its
    limits, or when openpyxl kept no relationships to find the drawings by: charts may
    then be unknown, so the workbook may hold more than were found.
    """
    from .xlsx_drawings import read_sheet_drawings_checked

    try:
        sheets = [(worksheet.title, _drawing_targets(worksheet)) for worksheet in worksheets]
    except AttributeError:
        return {}, False
    try:
        objects, complete = read_sheet_drawings_checked(data, sheets)
    except Exception:  # noqa: BLE001 — placeholders are a bonus on the grid
        return {}, True
    found: dict[int, list[Any]] = {}
    for obj in objects:
        if obj["kind"] in _UNSUPPORTED_KINDS and not obj["hidden"]:
            found.setdefault(obj["sheet"], []).append(obj)
    return found, complete


def _anchor_of(anchor: dict[str, Any]) -> SimpleNamespace:
    """A drawing-reader anchor in the shape ``_anchor_box`` reads."""

    def cell(marker: dict[str, int] | None) -> SimpleNamespace | None:
        return None if marker is None else SimpleNamespace(**marker)

    extent = anchor["ext"]
    return SimpleNamespace(
        _from=cell(anchor["from"]),
        to=cell(anchor["to"]),
        ext=None if extent is None else SimpleNamespace(**extent),
    )


def _unsupported_chart_boxes(
    objects: list[Any], geometry: _SheetGeometry, budget: _AnchorBudget
) -> tuple[list[dict[str, Any]], int]:
    """Where the placeholders of a worksheet's unreadable charts go, in anchor order, and
    how many of its chartex frames got no box.

    ``slot`` is the object's place among the worksheet's drawing objects of those kinds.
    An object with no anchor cell, one past the anchor budget, or one that cannot be
    placed is skipped on its own. A chartex frame is drawn nowhere else, so it is counted
    when skipped; a grouped or choice chart is listed on its own (see the caller).
    """
    boxes: list[dict[str, Any]] = []
    unboxed = 0
    for slot, obj in enumerate(objects):
        box = None
        if budget.take():
            try:
                box = _anchor_box(_anchor_of(obj["anchor"]), geometry)
            except Exception:  # noqa: BLE001 — one broken object must not cost the whole grid
                box = None
        if box is not None:
            boxes.append({"slot": slot, "kind": "unsupported", **box})
        elif obj["kind"] == "chartex":
            unboxed += 1
    boxes.sort(key=lambda box: (box["top"], box["left"]))
    return boxes, unboxed


def _column_letter(index: int) -> str:
    letters = ""
    while index > 0:
        letters = chr(65 + (index - 1) % 26) + letters
        index = (index - 1) // 26
    return letters


def _flat_value(value: Any) -> Any:
    """A cell's value with its type preserved (numbers stay numbers)."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return _number(value)
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, timedelta):
        return _display(value)
    return str(value)


def _flatten(
    worksheet: Any, cached: Any, covered: dict[tuple[int, int], tuple[int, int]]
) -> tuple[list[dict[str, str]], list[dict[str, Any]]]:
    """First-sheet columns/rows (values only, types preserved), read through merges."""
    if worksheet is None:
        return [], []
    height, width = worksheet.max_row, worksheet.max_column

    def read(row: int, column: int) -> Any:
        cell = worksheet.cell(row=row, column=column)
        value = cell.value
        if isinstance(value, str) and value.startswith("="):
            value = cached.cell(row=row, column=column).value
        if value is None:
            master = covered.get((row - 1, column - 1))
            if master is not None:
                value = worksheet.cell(row=master[0] + 1, column=master[1] + 1).value
        return _flat_value(value)

    seen: dict[str, int] = {}
    columns: list[dict[str, str]] = []
    for column in range(1, width + 1):
        label = str(read(1, column)).strip() or _column_letter(column)
        count = seen.get(label, 0)
        seen[label] = count + 1
        columns.append({"key": f"{label} ({count + 1})" if count else label, "label": label})

    rows: list[dict[str, Any]] = []
    for row in range(2, height + 1):
        entry: dict[str, Any] = {}
        has_value = False
        for column in range(1, width + 1):
            value = read(row, column)
            entry[columns[column - 1]["key"]] = value
            if value != "":
                has_value = True
        if has_value:
            rows.append(entry)
    return columns, rows


def xlsx_sheets_and_charts(
    data: bytes, *, read_only: bool = False
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """``xlsx_to_sheets`` plus where the charts sit (px boxes, sheet by sheet).

    The sheets dict is the wire shape the TypeScript twin also produces;
    the chart boxes travel beside it so that shape stays untouched. A box is
    ``{"sheet", "slot", "kind": "chart", "left", "top", "width", "height"}``
    (``slot`` is the chart's place in its worksheet's chart list); a chart that
    cannot be boxed — on a chart sheet (``sheet`` None) or with no anchor cell —
    is listed as ``{"sheet", "kind": "unboxed"}``.
    ``read_only=True`` is for a grid that is only looked at: it adds what the
    file shows on top of the editable shape — hidden sheets, rows and columns,
    number-format sections, conditional formats, fills, notes and links (see
    :mod:`.xlsx_fidelity`).
    """
    try:
        from openpyxl import load_workbook  # type: ignore[import-untyped]
    except ImportError as exc:
        from .converters import MissingConverterDependencyError

        raise MissingConverterDependencyError(
            "reading .xlsx needs openpyxl — install langchain-canvas[xlsx] "
            "or register your own converter for .xlsx"
        ) from exc

    # Two passes over the same bytes: one keeps the typed formulas, the other
    # the results Excel cached for them. openpyxl gives one or the other.
    workbook = load_workbook(io.BytesIO(data))
    values = load_workbook(io.BytesIO(data), data_only=True)
    default_style = workbook._cell_styles[0] if workbook._cell_styles else None

    sheets: list[dict[str, Any]] = []
    charts: list[dict[str, Any]] = []
    # Only the read-only preview needs the cap; the editable import keeps every picture.
    budget = _AnchorBudget(_MAX_BOXED_ANCHORS if read_only else math.inf)
    unsupported, drawings_complete = (
        _unsupported_chart_objects(data, workbook.worksheets) if read_only else ({}, True)
    )
    for index, worksheet in enumerate(workbook.worksheets):
        cached = values.worksheets[index]
        height, width = worksheet.max_row, worksheet.max_column

        # Merges first — Fortune needs both a `config.merge` entry and per-cell
        # `mc` markers: the master carries the value + span, the covered cells
        # only point back to it, so the content shows once across the span.
        merge: dict[str, dict[str, int]] = {}
        covered: dict[tuple[int, int], tuple[int, int]] = {}
        for merged in worksheet.merged_cells.ranges:
            key, entry = _parse_merge(merged)
            merge[key] = entry
            for row in range(entry["r"], entry["r"] + entry["rs"]):
                for column in range(entry["c"], entry["c"] + entry["cs"]):
                    if (row, column) != (entry["r"], entry["c"]):
                        covered[(row, column)] = (entry["r"], entry["c"])

        celldata: list[dict[str, Any]] = []
        border_info: list[dict[str, Any]] = []
        for row in range(1, height + 1):
            for column in range(1, width + 1):
                cell = worksheet.cell(row=row, column=column)
                styled = _styled(cell, default_style)
                # Borders are captured for every cell (merged ones too — a
                # box's edges live on its outer cells) so the grid's rules
                # match the source exactly.
                if styled:
                    border = cell.border
                    sides = {
                        "l": _border_side(border.left), "r": _border_side(border.right),
                        "t": _border_side(border.top), "b": _border_side(border.bottom),
                    }
                    if any(sides.values()):
                        value: dict[str, Any] = {"row_index": row - 1, "col_index": column - 1}
                        value.update({k: side for k, side in sides.items() if side})
                        border_info.append({"rangeType": "cell", "value": value})

                at = (row - 1, column - 1)
                master = covered.get(at)
                if master is not None:
                    celldata.append({"r": at[0], "c": at[1],
                                     "v": {"mc": {"r": master[0], "c": master[1]}}})
                    continue
                v = _cell_value(cell, cached.cell(row=row, column=column).value, styled)
                if v is not None:
                    span = merge.get(f"{at[0]}_{at[1]}")
                    if span:
                        v["mc"] = span  # this cell is a merge master
                    celldata.append({"r": at[0], "c": at[1], "v": v})

        # Auto-fit each column to its widest cell so short content isn't padded
        # out to wide empty columns. A stored column width is honoured as a
        # floor. Merged cells span several columns, so they size none of them.
        col_chars: dict[int, int] = {}
        for cell_entry in celldata:
            v = cell_entry["v"]
            if "mc" in v:
                continue
            text = v.get("m")
            length = len(text) if isinstance(text, str) else 0
            column = cell_entry["c"]
            if length > col_chars.get(column, 0):
                col_chars[column] = length
        columnlen: dict[int, int] = {}
        for column in range(width):
            # `.get`, not `[]` — indexing this holder invents a column with the
            # default width, which would pad every unsized column to one size.
            dimension = worksheet.column_dimensions.get(_column_letter(column + 1))
            stored = dimension.width if dimension is not None else None
            pixels = max(
                col_chars[column] * 8 + 20 if col_chars.get(column) else 0,
                stored * 7 + 5 if stored else 0,
            )
            if pixels:
                columnlen[column] = max(56, min(320, _round(pixels)))
        rowlen: dict[int, int] = {}
        for row in range(1, height + 1):
            dimension = worksheet.row_dimensions.get(row)
            stored_height = dimension.height if dimension is not None else None
            if stored_height:
                rowlen[row - 1] = _round(stored_height * 1.33)  # points -> px

        folded: tuple[frozenset[int], frozenset[int]] = (frozenset(), frozenset())
        if read_only:
            from .xlsx_fidelity import hidden_rows_and_columns

            folded = hidden_rows_and_columns(worksheet)
        sheets.append({
            "name": worksheet.title or f"Sheet{index + 1}",
            "id": f"sheet_{index}",
            "order": index,
            "status": 1 if index == 0 else 0,
            # Size the grid to the data plus a small buffer — enough to feel
            # like a real sheet, tight enough that the scrollbars stay
            # proportional and there is little empty grid to scroll past.
            "row": max(height + 8, 24),
            "column": max(width + 2, 10),
            "celldata": celldata,
            "config": {"merge": merge, "columnlen": columnlen,
                       "rowlen": rowlen, "borderInfo": border_info},
            "images": [],
        })
        if read_only:
            from .xlsx_fidelity import apply_read_only_fidelity

            apply_read_only_fidelity(sheets[-1], worksheet, cached)
        # Pictures and charts are placed after the rows are final (rotated text grows
        # them), so both share the sheet's geometry — charts with the grid's row border.
        sheets[-1]["images"] = _sheet_images(
            worksheet, _SheetGeometry(columnlen, rowlen, hidden=folded), budget
        )
        chart_geometry = _SheetGeometry(columnlen, rowlen, border=1, hidden=folded)
        boxes, unboxed = _sheet_chart_boxes(worksheet, chart_geometry, budget)
        charts.extend({"sheet": index, **box} for box in boxes)
        unreadable = unsupported.get(index, [])
        notices, unplaced = _unsupported_chart_boxes(unreadable, chart_geometry, budget)
        charts.extend({"sheet": index, **box} for box in notices)
        charts.extend({"sheet": index, "kind": "unboxed"} for _ in range(unboxed + unplaced))
        # openpyxl cannot read a chart inside a group or an mc:Choice, so the page that
        # draws it stays listed; a chartex frame is listed only when its notice has no box
        charts.extend(
            {"sheet": index, "kind": "unboxed"} for o in unreadable if o["kind"] != "chartex"
        )

    # A drawing read that a limit cut short may have hidden charts from us: the pages
    # that carry charts stay listed.
    if not drawings_complete:
        charts.append({"sheet": None, "kind": "unboxed"})

    # A chart sheet has no cells to anchor a chart to: listed, never boxed.
    for chartsheet in workbook.chartsheets:
        charts.extend({"sheet": None, "kind": "unboxed"} for _ in chartsheet._charts)

    if read_only:
        from .xlsx_fidelity import open_first_visible

        open_first_visible(sheets)

    first = workbook.worksheets[0] if workbook.worksheets else None
    first_covered: dict[tuple[int, int], tuple[int, int]] = {}
    if first is not None:
        for merged in first.merged_cells.ranges:
            _, entry = _parse_merge(merged)
            for row in range(entry["r"], entry["r"] + entry["rs"]):
                for column in range(entry["c"], entry["c"] + entry["cs"]):
                    if (row, column) != (entry["r"], entry["c"]):
                        first_covered[(row, column)] = (entry["r"], entry["c"])
    first_values = values.worksheets[0] if first is not None else None
    columns, rows = _flatten(first, first_values, first_covered)
    return {"sheets": sheets, "columns": columns, "rows": rows}, charts


def xlsx_to_sheets(data: bytes) -> dict[str, Any]:
    """An .xlsx workbook as Fortune sheets (rich) plus a flat first-sheet view.

    Returns ``{"sheets": [...], "columns": [...], "rows": [...]}`` — the same
    shape ``xlsxToSheets`` returns in the browser. Raises
    :class:`~langchain_canvas.converters.MissingConverterDependencyError` when
    ``openpyxl`` is absent.
    """
    parsed, _charts = xlsx_sheets_and_charts(data)
    return parsed

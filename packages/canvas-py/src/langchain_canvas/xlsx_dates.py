"""The text Excel shows for a date, a time or a duration.

:func:`format_moment` applies the date part of Excel's number-format language: date and
time tokens, the twelve-hour clock, hours past a day (``[h]:mm``), literals, and Korean
and Japanese day, month and AM/PM names when the format asks for them (``[$-412]``).
Other languages, eras (``ggge``) and Excel's own "system format" codes read as English.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from functools import lru_cache
from typing import Any


@dataclass(frozen=True)
class _Names:
    months: tuple[str, ...]
    months_short: tuple[str, ...]
    days: tuple[str, ...]  # Monday first, as Python counts weekdays
    days_short: tuple[str, ...]
    halves: tuple[str, str]


_ENGLISH = _Names(
    months=("January", "February", "March", "April", "May", "June", "July",
            "August", "September", "October", "November", "December"),
    months_short=("Jan", "Feb", "Mar", "Apr", "May", "Jun",
                  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"),
    days=("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"),
    days_short=("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"),
    halves=("AM", "PM"),
)
_KOREAN = _Names(
    months=tuple(f"{month}월" for month in range(1, 13)),
    months_short=tuple(str(month) for month in range(1, 13)),
    days=tuple(f"{day}요일" for day in "월화수목금토일"),
    days_short=tuple("월화수목금토일"),
    halves=("오전", "오후"),
)
_JAPANESE = _Names(
    months=tuple(f"{month}月" for month in range(1, 13)),
    months_short=tuple(str(month) for month in range(1, 13)),
    days=tuple(f"{day}曜日" for day in "月火水木金土日"),
    days_short=tuple("月火水木金土日"),
    halves=("午前", "午後"),
)
_NAMES_BY_LCID = {0x0412: _KOREAN, 0x0411: _JAPANESE}
_NAMES_BY_LANGUAGE = {"ko": _KOREAN, "ja": _JAPANESE}

#: The longest format Excel saves. A longer one is not read at all: its scans could cost
#: the square of its length.
MAX_FORMAT_LENGTH = 255
_CALENDAR = frozenset("ymdea")
_CLOCK = frozenset("hns")

_TOKEN = re.compile(
    r"""
      "(?P<quoted>[^"]*)"?
    | \\(?P<escaped>.)
    | _(?P<space>.)
    | \*(?P<fill>.)
    | \[(?P<elapsed>h+|m+|s+)\]
    | \[\$(?P<symbol>[^\]-]*)(?:-(?P<locale>[^\]]*))?\]
    | (?P<tag>\[[^\]]*\]|general)
    | (?P<half>am/pm|a/p)
    | (?P<date>y+|m+|d+|h+|s+|a{3,}|e+)
    | (?P<fraction>\.0+)
    | (?P<end>;)
    | (?P<literal>.)
    """,
    re.I | re.X | re.S,
)


@dataclass
class _Token:
    kind: str  # literal, elapsed, half, fraction, or the token's letter: y m n d h s a e
    text: str


@lru_cache(maxsize=512)
def _tokens(fmt: str) -> tuple[tuple[_Token, ...], _Names]:
    """The first section of a format as tokens, and the language of its names.

    A minute gets a kind of its own, ``n``: ``m`` and ``mm`` are minutes right after an
    hour or right before a second, whatever literals stand between, and months elsewhere.
    """
    tokens: list[_Token] = []
    names = _ENGLISH
    for found in _TOKEN.finditer(fmt if len(fmt) <= MAX_FORMAT_LENGTH else ""):
        kind, text = str(found.lastgroup), found.group(0)
        if kind == "end":
            break
        if kind in ("symbol", "locale"):
            names = _names_of(found.group("locale") or "") or names
            tokens.append(_Token("literal", found.group("symbol")))
        elif kind in ("quoted", "escaped"):
            tokens.append(_Token("literal", found.group(kind)))
        elif kind == "space":
            tokens.append(_Token("literal", " "))
        elif kind == "elapsed":
            tokens.append(_Token("elapsed", found.group("elapsed").lower()))
        elif kind == "date":
            tokens.append(_Token(text[0].lower(), text.lower()))
        elif kind == "fraction" and not (tokens and _unit(tokens[-1]) == "s"):
            tokens.append(_Token("literal", text))
        elif kind not in ("fill", "tag"):
            tokens.append(_Token(kind, text))
    units = [token for token in tokens if _unit(token)]
    for index, token in enumerate(units):
        after_hour = index > 0 and _unit(units[index - 1]) == "h"
        before_second = index + 1 < len(units) and _unit(units[index + 1]) == "s"
        if token.kind == "m" and len(token.text) <= 2 and (after_hour or before_second):
            token.kind = "n"
    return tuple(tokens), names


def _unit(token: _Token) -> str | None:
    """The letter of a date or time token, ``None`` for anything else."""
    if token.kind == "elapsed":
        return token.text[0]
    return token.kind if len(token.kind) == 1 else None


def _names_of(locale: str) -> _Names | None:
    """The names a format's locale asks for: ``412``, ``1000412`` or ``ko-KR``."""
    if re.fullmatch(r"[0-9a-fA-F]+", locale):
        return _NAMES_BY_LCID.get(int(locale, 16) & 0xFFFF)
    return _NAMES_BY_LANGUAGE.get(locale[:2].lower())


def is_day_name_format(fmt: str | None) -> bool:
    """Whether a format shows a day name alone (``[$-412]aaaa``), which openpyxl does not
    take for a date format."""
    return bool(fmt) and any(token.kind == "a" for token in _tokens(fmt or "")[0])


def format_moment(value: Any, fmt: str | None, epoch: datetime | None = None) -> str:
    """The text of a ``datetime``, ``date``, ``time`` or ``timedelta`` in an Excel format.

    ``fmt`` is the format as the file writes it, escapes included. One without a date or
    time token shows the value in ISO order. ``epoch`` is the workbook's day zero.
    A duration has no last day, so ``[h]:mm`` shows any; one past the calendar shows its
    number of days when the format asks for a date.
    """
    from openpyxl.utils.datetime import (  # type: ignore[import-untyped]
        WINDOWS_EPOCH,
        from_excel,
        to_excel,
    )

    epoch = epoch or WINDOWS_EPOCH
    tokens, names = _tokens(fmt or "")
    if not any(_unit(token) for token in tokens):
        tokens, names = _tokens(_plain_format(value))

    if isinstance(value, timedelta) and value < timedelta(0):
        return "-" + format_moment(-value, fmt, epoch)
    decimals = max((len(token.text) - 1 for token in tokens if token.kind == "fraction"), default=0)
    moment: Any
    if isinstance(value, timedelta):
        elapsed = _rounded(value, decimals)
        moment = (datetime.min + elapsed % timedelta(days=1)).time()
        if any(token.kind in _CALENDAR for token in tokens):
            days = elapsed / timedelta(days=1)
            try:
                moment = from_excel(days, epoch)
            except (OverflowError, ValueError):
                return f"{days:.15g}"
    else:
        moment = value
        if isinstance(value, date) and not isinstance(value, datetime):
            moment = datetime(value.year, value.month, value.day)
        elapsed = _rounded(timedelta(days=to_excel(moment, epoch)), decimals)
    # A time alone is on the day before the calendar starts, which Excel calls 1900-01-00.
    is_day_zero = isinstance(moment, time)
    if isinstance(moment, time):
        moment = datetime.combine(date(1900, 1, 1) if epoch == WINDOWS_EPOCH else epoch, moment)
        is_day_zero = epoch == WINDOWS_EPOCH
    # Only a clock that is shown is rounded: a date alone never becomes the next day.
    if any(_unit(token) in _CLOCK or token.kind in ("elapsed", "half") for token in tokens):
        part = timedelta(microseconds=moment.microsecond)
        try:
            moment += _rounded(part, decimals) - part
        except OverflowError:
            pass  # the last moment of the year 9999 has no next second

    is_half_day = any(token.kind == "half" for token in tokens)
    shown = []
    for token in tokens:
        if token.kind == "elapsed":
            size = {"h": 3600, "m": 60, "s": 1}[token.text[0]]
            shown.append(str(elapsed // timedelta(seconds=size)).zfill(len(token.text)))
        else:
            shown.append(_shown(token, moment, names, is_half_day, is_day_zero))
    return "".join(shown)


def _plain_format(value: Any) -> str:
    if isinstance(value, timedelta):
        return "[h]:mm:ss"
    return "hh:mm:ss" if isinstance(value, time) else "yyyy-mm-dd"


def _rounded(value: timedelta, decimals: int) -> timedelta:
    """A duration with its seconds rounded, a half up, to the digits that are shown."""
    unit = timedelta(microseconds=10 ** max(0, 6 - decimals))
    try:
        return (value + unit / 2) // unit * unit
    except OverflowError:
        return value  # the longest duration Python holds


def _shown(
    token: _Token, moment: datetime, names: _Names, is_half_day: bool, is_day_zero: bool
) -> str:
    kind, size = token.kind, len(token.text)
    if kind == "y":
        return f"{moment.year % 100:02d}" if size <= 2 else str(moment.year)
    if kind == "e":
        return str(moment.year)
    if kind == "m" and size >= 3:
        month = moment.month - 1
        if size == 3:
            return names.months_short[month]
        return names.months[month][0] if size == 5 else names.months[month]
    if kind == "a" or (kind == "d" and size >= 3):
        weekday = 5 if is_day_zero else moment.weekday()
        return (names.days_short if size == 3 else names.days)[weekday]
    if kind == "half":
        half = moment.hour >= 12
        return token.text.split("/")[half] if size == 3 else names.halves[half]
    if kind == "fraction":
        return "." + f"{moment.microsecond:06d}"[: size - 1].ljust(size - 1, "0")
    number = {
        "m": moment.month,
        "n": moment.minute,
        "d": 0 if is_day_zero else moment.day,
        "h": (moment.hour % 12 or 12) if is_half_day else moment.hour,
        "s": moment.second,
    }.get(kind)
    return token.text if number is None else str(number).zfill(min(size, 2))

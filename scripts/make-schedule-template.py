"""Builds the Excel template on the admin Schedule page, for ice times typed in by hand.

    pip install openpyxl
    python scripts/make-schedule-template.py

It writes frontend/public/templates/obhl-ice-times-template.xlsx. The page reads the columns by
name (frontend/src/components/admin/schedule/iceTimes.js), so keep the names in step.
"""
from datetime import date, datetime, time
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

OUT = Path(__file__).resolve().parent.parent / "frontend/public/templates/obhl-ice-times-template.xlsx"
ROWS = 300
COLUMNS = [("Date", 14, "m/d/yyyy"), ("Time", 12, "h:mm AM/PM"), ("Rink", 14, "General"), ("Week (optional)", 18, "0")]

HEADER_FONT = Font(bold=True, color="FFFFFF", size=12)
HEADER_FILL = PatternFill("solid", fgColor="1F2A36")


def header(ws, row):
    for col, (name, width, _) in enumerate(COLUMNS, start=1):
        cell = ws.cell(row=row, column=col, value=name)
        cell.font, cell.fill = HEADER_FONT, HEADER_FILL
        cell.alignment = Alignment(horizontal="left", vertical="center")
        ws.column_dimensions[cell.column_letter].width = width
    ws.row_dimensions[row].height = 22


def style(ws, row):
    for col, (_, _, number_format) in enumerate(COLUMNS, start=1):
        cell = ws.cell(row=row, column=col)
        cell.number_format = number_format
        cell.alignment = Alignment(horizontal="left")


def rule(ws, column, error, **kwargs):
    dv = DataValidation(allow_blank=True, showErrorMessage=True, errorTitle="Check this cell", error=error, **kwargs)
    dv.add(f"{column}2:{column}{ROWS + 1}")
    ws.add_data_validation(dv)


wb = Workbook()
wb.properties.creator = "OBHL"
wb.properties.created = wb.properties.modified = datetime(2027, 1, 1)

ice = wb.active
ice.title = "Ice times"
header(ice, 1)
for r in range(2, ROWS + 2):
    style(ice, r)
ice.freeze_panes = "A2"
rule(ice, "A", "Type a date like 1/8/2027.", type="date", operator="greaterThan", formula1="43831")
rule(ice, "B", "Type a time like 7:00 PM.", type="time", operator="between", formula1="0", formula2="0.999988")
rule(ice, "C", "Pick Cardinal or Tubbs.", type="list", formula1='"Cardinal,Tubbs"')
rule(ice, "D", "Type a week number like 1, or leave it empty.", type="whole", operator="greaterThan", formula1="0")

guide = wb.create_sheet("How to fill this in")
guide_lines = [
    "Fill in the “Ice times” sheet, one row for each game slot. Then add the file on the Schedule page.",
    "Date: the day of the game, like 1/8/2027.",
    "Time: when the game starts, with AM or PM, like 7:00 PM.",
    "Rink: pick Cardinal or Tubbs from the list.",
    "Week: leave this empty and the site works out the weeks. If you fill it in, fill it in on every row.",
    "Include the playoff weeks. The last three weeks are kept for playoffs.",
    "You don’t need team names. The site sets the matchups.",
]
header(guide, 1)
examples = [(date(2027, 1, 8), time(19, 0), "Tubbs"), (date(2027, 1, 8), time(19, 15), "Cardinal"), (date(2027, 1, 15), time(20, 15), "Tubbs")]
for r, example in enumerate(examples, start=2):
    style(guide, r)
    for col, value in enumerate(example, start=1):
        guide.cell(row=r, column=col, value=value)
for r, line in enumerate(guide_lines, start=6):
    guide.cell(row=r, column=1, value=line)
guide["A6"].font = Font(bold=True)

OUT.parent.mkdir(parents=True, exist_ok=True)
wb.save(OUT)
print(f"Wrote {OUT}")

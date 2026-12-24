"""Turn the official price PDFs into CSVs the database can load.

Run:  uv run --no-project --with pdfplumber python scripts/import_prices.py

1. Reads every PDF listed in data/prices/sources.csv into data/prices/raw/<id>.csv
2. Matches data/ingredients.csv to those rows and writes data/prices/official_prices.csv

It stops with an error if an ingredient matches no row, or more than one. A price is
never filled in or estimated. Compare the output with the PDF before loading it.
"""
import csv
import re
import sys
from pathlib import Path

import pdfplumber

ROOT = Path(__file__).resolve().parent.parent
PRICES = ROOT / "data" / "prices"


def clean(cell):
    return " ".join((cell or "").split()).replace("’", "'")


def read_da(pdf):
    """DA table: commodity | specification | price. A row with only a name is a section."""
    section = ""
    for page in pdf.pages:
        for table in page.extract_tables():
            for row in table:
                if len(row) != 3:
                    continue  # the header is also picked up as a one-column table
                item, spec, price = map(clean, row)
                if item == "COMMODITY":
                    continue
                if not price:
                    section = item
                    continue
                yield page.page_number, section, item, spec, price


def read_dti(pdf):
    """DTI sheet: three side-by-side blocks of item | unit | SRP."""
    for page in pdf.pages:
        blocks = []
        for table in page.extract_tables():
            for start in range(0, len(table[0]), 3):
                blocks.append([[clean(c) for c in row[start:start + 3]] for row in table])
        section = ""
        for block in blocks:
            for item, unit, price in block:
                if not item or unit == "UNIT":
                    continue
                if not price:
                    section = item
                    continue
                yield page.page_number, section, item, unit, price


def read_csv(path):
    with open(path, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def write_csv(path, header, rows):
    path.parent.mkdir(exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(header)
        w.writerows(rows)


def to_centavos(text):
    if not re.fullmatch(r"\d{1,3}(,?\d{3})*\.\d{2}", text):
        raise ValueError(f"not a price: {text!r}")
    return int(text.replace(",", "").replace(".", ""))


def main():
    raw = {}
    for src in read_csv(PRICES / "sources.csv"):
        kind = src["id"].split("-")[0]
        with pdfplumber.open(PRICES / "pdf" / src["pdf"]) as pdf:
            rows = list({"da": read_da, "dti": read_dti}[kind](pdf))
        if not rows:
            sys.exit(f"{src['id']}: no rows found. Did the PDF layout change?")
        write_csv(PRICES / "raw" / f"{src['id']}.csv", ["page", "section", "item", "spec", "price"], rows)
        raw[kind] = (src["id"], rows)

    out, errors, unpriced = [], [], []
    for ing in read_csv(ROOT / "data" / "ingredients.csv"):
        if not ing["source_id"]:
            unpriced.append(ing["id"])
            continue
        source_id, rows = raw[ing["source_id"]]
        hits = [r for r in rows
                if r[1] == ing["source_section"] and r[2] == ing["source_item"]
                and (not ing["source_spec"] or r[3] == ing["source_spec"])]
        if len(hits) != 1:
            errors.append(f"{ing['id']}: {len(hits)} matching rows")
        elif hits[0][4] == "n/a":
            unpriced.append(ing["id"])
        else:
            # DTI prices are per pack, so our pack size must equal the printed one.
            size = re.match(r"(\d+)(g|mL|ml)$", hits[0][3])
            if ing["source_id"] == "dti" and ing["unit"] != "pc" and (not size or size[1] != ing["price_qty"]):
                errors.append(f"{ing['id']}: pack is {hits[0][3]}, ingredients.csv says {ing['price_qty']}")
                continue
            out.append([ing["id"], source_id, to_centavos(hits[0][4]), hits[0][0]])
    if errors:
        sys.exit("\n".join(errors))
    write_csv(PRICES / "official_prices.csv", ["ingredient_id", "source_id", "price_centavos", "pdf_page"], out)
    print(f"{len(out)} priced, {len(unpriced)} need your own price: {', '.join(unpriced)}")


if __name__ == "__main__":
    main()

"""Load the approved content sheet (xlsx) into a flat dict of fields."""
from __future__ import annotations

import os

import openpyxl

FIELDS = {
    "product_name": "Product Name",
    "brand": "Brand",
    "country": "Country of Market",
    "net_quantity": "Package Size / Net Weight",
    "upc": "UPC / Barcode",
    "statement_of_identity": "Legal Name / Statement of Identity",
    "allergen": "Allergen Information",
    "storage": "Storage Instructions",
    "ingredients": "Ingredient List",
    "marketing_copy": "Marketing Copy",
    "dietary": "Dietary Information",
    "claims": "Front/Back Panel Claims & Certifications",
    "servings": "Number of Servings per Package",
    "serving_size": "Serving Size",
    "nf_format": "Nutrition Panel Format",
    "nf_footnote": "Nutrition Panel Bottom Statement",
    "sweetener": "Nutritive Sweetener",
}


def load(path: str) -> dict:
    wb = openpyxl.load_workbook(path, data_only=True)
    ws = wb.worksheets[0]
    rows = [[c for c in r] for r in ws.iter_rows(values_only=True)]
    out: dict = {"_source": os.path.basename(path), "_cells": {}}
    for key, label in FIELDS.items():
        for ri, row in enumerate(rows):
            for ci, cell in enumerate(row):
                if isinstance(cell, str) and cell.strip() == label:
                    val = next((v for v in row[ci + 1:] if v not in (None, "")), None)
                    if val is not None and key not in out:
                        out[key] = str(val).strip()
                        out["_cells"][key] = f"{ws.title}!{openpyxl.utils.get_column_letter(ci + 2)}{ri + 1}"
    # nutrition table: rows after "Nutrient Composition", first value column
    nut, start = {}, None
    for ri, row in enumerate(rows):
        if row and row[0] == "Nutrient Composition":
            start = ri
            out["nutrition_basis"] = str(row[1])
            continue
        if start is not None and row and row[0]:
            vals = [v for v in row[1:] if v is not None]
            if vals:
                nut[str(row[0]).strip()] = {"amount": str(vals[0]), "dv": str(vals[1]) if len(vals) > 1 else None}
    out["nutrition"] = nut
    return out

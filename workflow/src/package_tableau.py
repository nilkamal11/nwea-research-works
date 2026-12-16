"""Serialize R outputs with Tableau's Hyper API and package the workbook."""
import csv
from pathlib import Path
import os
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

from tableauhyperapi import (
    Connection, CreateMode, HyperProcess, Inserter, SqlType, TableDefinition,
    TableName, Telemetry,
)

ROOT = Path(__file__).resolve().parents[1]
from workbook import TABLES, definition
TYPES = {str: SqlType.text(), float: SqlType.double(), int: SqlType.big_int()}


def write_table(connection, table, filename, conversions):
    with (ROOT / "output" / filename).open(encoding="utf-8-sig", newline="") as stream:
        rows = csv.reader(stream)
        header = next(rows)
        types = [conversions.get(name, str) for name in header]
        definition = TableDefinition(TableName("Extract", table), [
            TableDefinition.Column(field, TYPES[convert])
            for field, convert in zip(header, types, strict=True)
        ])
        connection.catalog.create_table(definition)
        size = 0
        with Inserter(connection, definition) as sink:
            for row in rows:
                sink.add_row([convert(value) for convert, value in zip(types, row, strict=True)])
                size += 1
            sink.execute()
    count = connection.execute_scalar_query(f'SELECT COUNT(*) FROM {definition.table_name}')
    if count != size or size == 0:
        raise ValueError(f"Row count mismatch for {table}")
    print(f"{table}: {count:,} rows")


def main():
    with TemporaryDirectory(dir=ROOT) as temp:
        extract = Path(temp) / "Research.hyper"
        with HyperProcess(Telemetry.DO_NOT_SEND_USAGE_DATA_TO_TABLEAU,
                          parameters={"log_dir": ""}) as process:
            with Connection(process.endpoint, str(extract), CreateMode.CREATE) as connection:
                connection.catalog.create_schema("Extract")
                for name, (file, conversions) in TABLES.items():
                    write_table(connection, name, file, conversions)
        target = Path(temp) / os.environ.get("WORKBOOK_NAME", "NWEA Research Works.twbx")
        with ZipFile(target, "w", ZIP_DEFLATED) as package:
            package.writestr("Research.twb",definition)
            package.write(extract, "Data/Research.hyper")
        with ZipFile(target) as package:
            if package.testzip() is not None:
                raise ValueError("Workbook archive failed its integrity check")
        target.replace(ROOT / target.name)


if __name__ == "__main__":
    main()

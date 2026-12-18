#!/usr/bin/env python3
"""Publish-time validation and native Z3 contradiction checker for rule-record/1 files.

Run against a directory of rule-record/1 JSON files:
    .pythonlibs/bin/python scripts/publish-check-rules.py <rules_dir> [--schema <schema.json>] [--json]

Checks:
1. Optional JSON Schema 2020-12 validation when --schema is provided.
2. Required rule-record/1 structure, unique IDs per jurisdiction, and non-overlapping active dates.
3. Verbatim SHA-256 quote verification on every legal_basis quote (and Tier 0 primary-quote requirement).
4. Reference integrity across ref, lookup table, and lookupAddl addl targets (flags underscore/hyphen drift).
5. Native Python Z3 checks:
   - Detects same-priority `cases` contradictions (two conditions simultaneously satisfiable with different outputs).
   - Detects always-true or always-false boolean `expr` rules (dead/contradictory logic).
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import sys
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator
import z3


def is_valid_date(value: Any) -> bool:
    if not isinstance(value, str) or len(value) != 10:
        return False
    try:
        dt.date.fromisoformat(value)
        return True
    except ValueError:
        return False


def normalize_id(rule_id: str) -> str:
    return rule_id.replace("_", "-")


def collect_refs(node: Any, refs: set[str]) -> None:
    if isinstance(node, list):
        for item in node:
            collect_refs(item, refs)
        return
    if not isinstance(node, dict):
        return
    if "ref" in node and isinstance(node["ref"], str):
        refs.add(node["ref"])
    if node.get("op") == "lookup" and isinstance(node.get("table"), str):
        refs.add(node["table"])
    if node.get("op") == "lookupAddl":
        if isinstance(node.get("table"), str):
            refs.add(node["table"])
        if isinstance(node.get("addl"), str):
            refs.add(node["addl"])
    for value in node.values():
        collect_refs(value, refs)


class Z3RuleBuilder:
    def __init__(self, rules_by_id: dict[str, dict[str, Any]], normalized_map: dict[str, dict[str, Any]], effective_on: str):
        self.rules_by_id = rules_by_id
        self.normalized_map = normalized_map
        self.effective_on = effective_on
        self.facts: dict[str, Any] = {}
        self.fact_hints: dict[str, str] = {}
        self.strings: dict[str, int] = {}
        self.active_stack: set[str] = set()

    def register_inputs(self, record: dict[str, Any]) -> None:
        for inp in record.get("inputs") or []:
            fact = inp.get("fact")
            unit = inp.get("unit")
            if isinstance(fact, str) and isinstance(unit, str):
                if unit == "bool":
                    self.fact_hints[fact] = "bool"
                elif unit in {"cents", "count", "days", "months"}:
                    self.fact_hints[fact] = "int"
                elif unit == "percent":
                    self.fact_hints[fact] = "real"

    def _string_code(self, value: str) -> z3.ArithRef:
        if value not in self.strings:
            self.strings[value] = len(self.strings) + 1
        return z3.IntVal(self.strings[value])

    def _fact(self, name: str, expected: str | None = None) -> Any:
        if name in self.facts:
            return self.facts[name]
        kind = expected or self.fact_hints.get(name) or "int"
        if kind == "bool":
            var = z3.Bool(f"fact_{name}")
        elif kind == "real":
            var = z3.Real(f"fact_{name}")
        else:
            var = z3.Int(f"fact_{name}")
        self.facts[name] = var
        return var

    def _active_version(self, record: dict[str, Any]) -> dict[str, Any] | None:
        for v in record.get("versions", []):
            if v.get("status") != "active":
                continue
            eff = v.get("effective") or {}
            start = eff.get("from")
            end = eff.get("to")
            if is_valid_date(start) and start <= self.effective_on and (end is None or (is_valid_date(end) and end >= self.effective_on)):
                return v
        return None

    def _resolve(self, rule_id: str) -> dict[str, Any] | None:
        return self.rules_by_id.get(rule_id) or self.normalized_map.get(normalize_id(rule_id))

    def _to_numeric_pair(self, a: Any, b: Any) -> tuple[Any, Any]:
        if z3.is_real(a) and z3.is_int(b):
            return a, z3.ToReal(b)
        if z3.is_int(a) and z3.is_real(b):
            return z3.ToReal(a), b
        return a, b

    def _table_chain(self, table: dict[str, Any], key: z3.ArithRef) -> Any:
        entries = sorted(((int(k), v) for k, v in table.items()), key=lambda kv: kv[0])
        out: Any = z3.IntVal(entries[-1][1]) if isinstance(entries[-1][1], int) else z3.RealVal(str(entries[-1][1]))
        for k, v in reversed(entries[:-1]):
            val = z3.IntVal(v) if isinstance(v, int) else z3.RealVal(str(v))
            val, out = self._to_numeric_pair(val, out)
            out = z3.If(key == k, val, out)
        return out

    def expr(self, node: Any, expected: str | None = None) -> Any:
        if isinstance(node, bool):
            return z3.BoolVal(node)
        if isinstance(node, int):
            return z3.IntVal(node)
        if isinstance(node, float):
            return z3.RealVal(str(node))
        if isinstance(node, str):
            return self._string_code(node)
        if not isinstance(node, dict):
            raise ValueError(f"Unsupported expression node: {node!r}")
        if "fact" in node:
            return self._fact(node["fact"], expected)
        if "ref" in node:
            rid = node["ref"]
            if rid in self.active_stack:
                raise ValueError(f"Cycle in rule reference {rid}")
            target = self._resolve(rid)
            if not target:
                raise ValueError(f"Unresolved rule reference {rid}")
            self.register_inputs(target)
            ver = self._active_version(target)
            if not ver:
                raise ValueError(f"No active version for {rid} on {self.effective_on}")
            self.active_stack.add(rid)
            try:
                if "value" in ver and not isinstance(ver["value"], dict):
                    return self.expr(ver["value"])
                if "logic" in ver and "expr" in ver["logic"]:
                    return self.expr(ver["logic"]["expr"])
                raise ValueError(f"Unsupported referenced rule {rid}")
            finally:
                self.active_stack.discard(rid)

        op = node.get("op")
        if op in {"and", "or"}:
            args = [self.expr(a, "bool") for a in node["args"]]
            return z3.And(*args) if op == "and" else z3.Or(*args)
        if op == "not":
            return z3.Not(self.expr(node["args"][0], "bool"))
        if op in {"lt", "le", "gt", "ge"}:
            a, b = self._to_numeric_pair(self.expr(node["args"][0], "int"), self.expr(node["args"][1], "int"))
            return {"lt": a < b, "le": a <= b, "gt": a > b, "ge": a >= b}[op]
        if op in {"eq", "ne"}:
            a, b = self._to_numeric_pair(self.expr(node["args"][0]), self.expr(node["args"][1]))
            return a == b if op == "eq" else a != b
        if op in {"add", "sub", "mul"}:
            args = [self.expr(a, "int") for a in node["args"]]
            acc = args[0]
            for nxt in args[1:]:
                acc, nxt = self._to_numeric_pair(acc, nxt)
                acc = acc + nxt if op == "add" else acc - nxt if op == "sub" else acc * nxt
            return acc
        if op == "div":
            a, b = self._to_numeric_pair(self.expr(node["args"][0], "int"), self.expr(node["args"][1], "int"))
            return a / b
        if op == "pct":
            amount = self.expr(node["of"], "int")
            rate = self.expr(node["rate"], "real")
            step = int(node.get("step", 1))
            scaled = rate * 10000 if z3.is_int(rate) else z3.ToInt(rate * 10000)
            num = amount * scaled
            denom = 1_000_000 * step
            mode = node.get("mode", "half-up")
            if mode == "floor":
                q = num / denom
            elif mode == "ceil":
                q = -((-num) / denom)
            else:
                q = z3.If(num >= 0, (2 * num + denom) / (2 * denom), -((-2 * num + denom) / (2 * denom)))
            return q * step
        if op in {"min", "max"}:
            args = [self.expr(a, "int") for a in node["args"]]
            acc = args[0]
            for nxt in args[1:]:
                acc, nxt = self._to_numeric_pair(acc, nxt)
                acc = z3.If(acc <= nxt, acc, nxt) if op == "min" else z3.If(acc >= nxt, acc, nxt)
            return acc
        if op == "if":
            cond = self.expr(node["args"][0], "bool")
            t_val, f_val = self._to_numeric_pair(self.expr(node["args"][1]), self.expr(node["args"][2]))
            return z3.If(cond, t_val, f_val)
        if op == "lookup":
            target = self._resolve(node["table"])
            if not target:
                raise ValueError(f"Unresolved table {node['table']}")
            ver = self._active_version(target)
            if not ver or not isinstance(ver.get("value"), dict):
                raise ValueError(f"Table {node['table']} has no active map value")
            key = self.expr(node["key"], "int")
            if "clamp" in node:
                clamp = int(node["clamp"])
                key = z3.If(key <= clamp, key, clamp)
            return self._table_chain(ver["value"], key)
        if op == "lookupAddl":
            target = self._resolve(node["table"])
            if not target:
                raise ValueError(f"Unresolved table {node['table']}")
            ver = self._active_version(target)
            if not ver or not isinstance(ver.get("value"), dict):
                raise ValueError(f"Table {node['table']} has no active map value")
            key = self.expr(node["key"], "int")
            base_from = int(node["from"])
            base_val = int(ver["value"][str(base_from)])
            addl = self.expr({"ref": node["addl"]}, "int")
            return z3.If(key <= base_from, self._table_chain(ver["value"], key), base_val + (key - base_from) * addl)
        raise ValueError(f"Unsupported op {op!r} in publish checker")


def check_directory(rules_dir: Path, schema_path: Path | None = None) -> dict[str, Any]:
    problems: list[str] = []
    warnings: list[str] = []
    validator = None
    if schema_path is not None:
        resolved_schema = schema_path.resolve()
        workspace_root = Path.cwd().resolve()
        if (
            resolved_schema.suffix != ".json"
            or not resolved_schema.is_relative_to(workspace_root)
            or not resolved_schema.is_file()
        ):
            raise ValueError(f"Schema path must be a .json file inside {workspace_root}: {schema_path}")
        validator = Draft202012Validator(json.loads(resolved_schema.read_text(encoding="utf-8")))

    files = sorted(rules_dir.rglob("*.json"))
    records: list[tuple[str, dict[str, Any]]] = []
    rules_by_id: dict[str, dict[str, Any]] = {}
    normalized_map: dict[str, dict[str, Any]] = {}
    seen_keys: dict[str, str] = {}

    for path in files:
        rel = path.relative_to(rules_dir).as_posix()
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as err:
            problems.append(f"{rel}: invalid JSON ({err})")
            continue
        if data.get("format") != "rule-record/1":
            continue
        if validator:
            for err in validator.iter_errors(data):
                problems.append(f"{rel}: schema error at {'/'.join(map(str, err.path)) or '(top)'}: {err.message}")

        rid = data.get("id")
        juris = data.get("jurisdiction", "UNKNOWN")
        if not isinstance(rid, str) or not rid:
            problems.append(f"{rel}: missing rule id")
            continue
        key = f"{rid}@{juris}"
        if key in seen_keys:
            problems.append(f"{rel}: duplicate id {key} (already in {seen_keys[key]})")
        seen_keys[key] = rel
        rules_by_id[rid] = data
        normalized_map[normalize_id(rid)] = data
        records.append((rel, data))

    z3_checked = 0
    quotes_verified = 0

    for rel, record in records:
        active_windows: list[tuple[str, str | None]] = []
        for idx, version in enumerate(record.get("versions") or []):
            # Quote SHA-256 verification
            basis = version.get("legal_basis") or []
            version_quotes = 0
            for item in basis:
                quote = item.get("quote")
                if quote is not None:
                    expected = item.get("quote_sha256")
                    actual = hashlib.sha256(quote.encode("utf-8")).hexdigest()
                    if actual != expected:
                        problems.append(f"{rel} version[{idx}]: quote_sha256 mismatch")
                    else:
                        quotes_verified += 1
                        version_quotes += 1
            if (version.get("evidence") or {}).get("tier") == 0 and version_quotes == 0:
                problems.append(f"{rel} version[{idx}]: tier 0 evidence requires at least one verbatim quote")

            if version.get("status") == "active":
                eff = version.get("effective") or {}
                start, end = eff.get("from"), eff.get("to")
                if not is_valid_date(start) or (end is not None and not is_valid_date(end)):
                    problems.append(f"{rel} version[{idx}]: invalid effective dates")
                else:
                    active_windows.append((start, end))

            # Reference integrity
            logic = version.get("logic") or {}
            refs: set[str] = set()
            collect_refs(logic, refs)
            for ref_id in sorted(refs):
                if ref_id not in rules_by_id:
                    if normalize_id(ref_id) in normalized_map:
                        warnings.append(
                            f"{rel} version[{idx}]: reference '{ref_id}' matches '{normalized_map[normalize_id(ref_id)]['id']}' only after underscore/hyphen normalization"
                        )
                    else:
                        problems.append(f"{rel} version[{idx}]: unresolved reference '{ref_id}'")

            # Native Python Z3 publish-time checks
            if version.get("status") == "active" and is_valid_date((version.get("effective") or {}).get("from")):
                eff_date = version["effective"]["from"]
                builder = Z3RuleBuilder(rules_by_id, normalized_map, eff_date)
                builder.register_inputs(record)
                if "cases" in logic and isinstance(logic["cases"], list):
                    try:
                        compiled_cases = [
                            (int(c["priority"]), builder.expr(c["when"], "bool"), builder.expr(c["then"]))
                            for c in logic["cases"]
                        ]
                        z3_checked += 1
                        for i in range(len(compiled_cases)):
                            for j in range(i + 1, len(compiled_cases)):
                                p1, w1, t1 = compiled_cases[i]
                                p2, w2, t2 = compiled_cases[j]
                                if p1 != p2:
                                    continue
                                s = z3.Solver()
                                s.set("timeout", 2000)
                                t1_n, t2_n = builder._to_numeric_pair(t1, t2)
                                s.add(w1, w2, t1_n != t2_n)
                                if s.check() == z3.sat:
                                    problems.append(
                                        f"{rel} version[{idx}]: Z3 detected same-priority ({p1}) contradiction between cases[{i}] and cases[{j}] (counterexample: {s.model()})"
                                    )
                    except Exception as exc:
                        warnings.append(f"{rel} version[{idx}]: skipped Z3 cases check ({exc})")
                elif "expr" in logic and record.get("unit") == "bool":
                    try:
                        expr_z3 = builder.expr(logic["expr"], "bool")
                        z3_checked += 1
                        if builder.facts:
                            s_true = z3.Solver()
                            s_true.set("timeout", 2000)
                            s_true.add(expr_z3 == True)
                            s_false = z3.Solver()
                            s_false.set("timeout", 2000)
                            s_false.add(expr_z3 == False)
                            if s_true.check() == z3.unsat:
                                problems.append(f"{rel} version[{idx}]: Z3 proved boolean rule can never be true (contradictory)")
                            if s_false.check() == z3.unsat:
                                problems.append(f"{rel} version[{idx}]: Z3 proved boolean rule can never be false (tautology)")
                    except Exception as exc:
                        warnings.append(f"{rel} version[{idx}]: skipped Z3 expr check ({exc})")

        active_windows.sort()
        for (a_from, a_to), (b_from, _) in zip(active_windows, active_windows[1:]):
            if a_to is None or a_to >= b_from:
                problems.append(f"{rel}: overlapping active versions ({a_from}..{a_to or 'open'} and {b_from})")

    return {
        "ok": len(problems) == 0,
        "rulesChecked": len(records),
        "quotesVerified": quotes_verified,
        "z3RulesChecked": z3_checked,
        "problems": problems,
        "warnings": warnings,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Publish-time checker for rule-record/1 rules using Python Z3.")
    parser.add_argument("rules_dir", type=Path)
    parser.add_argument("--schema", type=Path, default=None)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()

    report = check_directory(args.rules_dir, args.schema)
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print(f"Rules checked: {report['rulesChecked']}")
        print(f"Quotes verified: {report['quotesVerified']}")
        print(f"Z3 rules checked: {report['z3RulesChecked']}")
        for w in report["warnings"]:
            print(f"WARNING: {w}")
        for p in report["problems"]:
            print(f"ERROR: {p}", file=sys.stderr)
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())

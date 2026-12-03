#!/usr/bin/env python3
r"""List validation rules that accept null for a column PostgreSQL requires (candidates, not verdicts).

    python3 scripts/required-columns-scan.py [database]        (default: hexa_test, built from every migration)

For every model with a table it takes the table's NOT NULL columns and looks, in the controllers that mention the
model, for a rule `'<column>' => 'nullable…'` or `['nullable', …]`. Such a request passes validation and then fails
the save with SQLSTATE 23502 and a 500 — unless the controller or the model handles the null. On 3 December 2026 it
listed 315 rules; a lead's, a company's and a planner task's were confirmed failing and fixed with
App\Traits\KeepsRequiredColumns, contacts, CRM tasks and pipelines were confirmed fine, the rest is unverified.
A hit is confirmed by sending `{"<column>": null}` to the endpoint on a PostgreSQL database (docs/handoff/2026-12-03).
It matches columns by name across every model a file mentions, so some hits name the wrong table.
"""
import re, subprocess, pathlib, sys
root = pathlib.Path('.')
DATABASE = sys.argv[1] if len(sys.argv) > 1 else 'hexa_test'
def q(sql):
    out = subprocess.run(['su', 'postgres', '-c', f'psql -d {DATABASE} -tAc "{sql}"'], capture_output=True, text=True).stdout
    return [l.split('|') for l in out.strip().splitlines() if l]
required = {}
for table, column, default in q("select table_name, column_name, coalesce(column_default,'') from information_schema.columns where table_schema='public' and is_nullable='NO'"):
    if column in ('id', 'created_at', 'updated_at', 'organization_id') or default.startswith('nextval'):
        continue
    required.setdefault(table, {})[column] = default
models = {}
for f in (root / 'app/Models').glob('*.php'):
    src = f.read_text(encoding='utf-8', errors='ignore')
    m = re.search(r"protected \$table\s*=\s*'([^']+)'", src)
    name = f.stem
    table = m.group(1) if m else None
    if not table:
        import re as _re
        snake = _re.sub(r'(?<!^)(?=[A-Z])', '_', name).lower()
        for cand in (snake + 's', snake + 'es', snake[:-1] + 'ies' if snake.endswith('y') else snake, snake):
            if cand in required: table = cand; break
    if table in required:
        models[name] = table
hits = []
for f in list((root / 'app/Http/Controllers').rglob('*.php')):
    src = f.read_text(encoding='utf-8', errors='ignore')
    for name, table in models.items():
        if not re.search(r'\b' + name + r'::|\b' + name + r'\s+\$|use App\\Models\\' + name + r';', src):
            continue
        for column in required[table]:
            for m in re.finditer(r"'" + re.escape(column) + r"'\s*=>\s*(\[\s*'nullable'|'(?:sometimes\|)?nullable)", src):
                line = src.count('\n', 0, m.start()) + 1
                hits.append((str(f), line, name, table, column, required[table][column]))
seen = set()
for h in sorted(hits):
    key = (h[0], h[1])
    if key in seen: continue
    seen.add(key)
    print(f"{h[0]}:{h[1]}  {h[3]}.{h[4]}  (default: {h[5] or 'none'})  model {h[2]}")
print(len(seen), 'rules')

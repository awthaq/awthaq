-- BASE-06: how does ORDER BY (database collation) order domain-shaped and non-canonical kid strings?
-- Run: docker exec -i <container> psql -U postgres -d awthaq -v ON_ERROR_STOP=1 -f - < this file
-- TEMP tables only; nothing persists.
\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on

SELECT 'VERSION|' || version();
SELECT 'COLLATE|' || datname || '|' || datcollate FROM pg_database WHERE datname = current_database();

CREATE TEMP TABLE probe (kind text, s text);
INSERT INTO probe (kind, s) VALUES
  ('domain', 'Acme.example'), ('domain', 'acme.example'), ('domain', 'acme-corp.example'),
  ('domain', 'acme.example.com'), ('domain', 'acme2.example'), ('domain', 'xn--bcher-kva.example'),
  ('domain', 'a-b.example'), ('domain', 'ab.example'), ('domain', 'a.b.example'),
  ('kid', 'Key_1'), ('kid', 'key-1'), ('kid', 'key_1'), ('kid', 'Key-1'), ('kid', 'KEY1'),
  ('kid', 'key10'), ('kid', 'key2'), ('kid', '2025-a'), ('kid', '_k'), ('kid', '-k');

SELECT 'PG|' || kind || '|' || row_number() OVER (PARTITION BY kind ORDER BY s) || '|' || s
  FROM probe ORDER BY kind, row_number() OVER (PARTITION BY kind ORDER BY s);
SELECT 'PGC|' || kind || '|' || row_number() OVER (PARTITION BY kind ORDER BY s COLLATE "C") || '|' || s
  FROM probe ORDER BY kind, row_number() OVER (PARTITION BY kind ORDER BY s COLLATE "C");

-- Row-value seek (KeysetSql: (key, id) > (?, ?)) over ties on the key.
CREATE TEMP TABLE seek (kind text, k text, id text);
INSERT INTO seek SELECT kind, s, 'a' FROM probe;
INSERT INTO seek SELECT kind, s, 'b' FROM probe WHERE s IN ('key-1', 'acme.example');
CREATE TEMP TABLE seek_ranked AS
  SELECT *, row_number() OVER (PARTITION BY kind ORDER BY k, id) AS rn FROM seek;

SELECT 'SEEK|' || kind || '|consistent=' || CASE WHEN bool_and(ok) THEN 't' ELSE 'f' END
FROM (
  SELECT r.kind,
    (SELECT array_agg(x.k || '/' || x.id ORDER BY x.k, x.id) FROM seek x
       WHERE x.kind = r.kind AND (x.k, x.id) > (r.k, r.id))
    IS NOT DISTINCT FROM
    (SELECT array_agg(y.k || '/' || y.id ORDER BY y.rn) FROM seek_ranked y
       WHERE y.kind = r.kind AND y.rn > r.rn) AS ok
  FROM seek_ranked r
) t
GROUP BY kind ORDER BY kind;

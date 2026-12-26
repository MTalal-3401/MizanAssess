# Runtime dependency review

The static browser application loads version-pinned distributions: Supabase JS 2.112.4, SheetJS 0.20.3, ExcelJS 4.4.0 and jsPDF 4.2.1. The previous jsPDF 2.5.2 is replaced with the security-fix release 4.2.1 ([upstream release notes](https://github.com/parallax/jsPDF/releases/tag/v4.2.1)). The browser dependency CI exercises real SDK loading, workbook serialization and PDF output in addition to offline UI smoke.

The Node project has no installed runtime packages; this does **not** imply its CDN or Deno dependencies are vulnerability-free. Full transitively resolved dependency/SRI audit, registry scanning and dependency vendoring are follow-up hardening work. Check the upstream security advisories before use with untrusted files.

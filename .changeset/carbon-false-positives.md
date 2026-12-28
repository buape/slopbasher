---
slopbasher: patch
---

Keep Carbon commands and listeners in their own modules when the only reference is a direct client registration. Report optional peer dependencies only when the package root loads them eagerly, not when a separate integration uses them.

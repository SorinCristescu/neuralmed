# Pacientul aparține cabinetului

Un Pacient există în interiorul unui singur Cabinet: același om care merge la două cabinete are două fișe separate, iar CNP-ul e unic doar în cadrul cabinetului. Am ales asta în locul unui pacient comun tuturor cabinetelor pentru că un registru comun ar arăta unui cabinet că pacientul lui merge și la altul (o problemă GDPR) și pentru că așa funcționează deja codul. Fișele aceluiași om se leagă doar când el însuși își face cont în portal (portabilitatea).

## Consequences

- Comentariile din schemă care spun „pacient independent de cabinet” sunt greșite și se corectează.
- Indexul unic global pe CNP (`patients_cnp_unique_idx`) devine unic per cabinet.

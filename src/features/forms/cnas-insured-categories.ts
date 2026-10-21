// The CNAS nomenclature of insured categories («nomenclatorul de categorii de
// asigurați», SIUI <PersonCategories>), the categories IN FORCE on 2026-10-22.
//
// Source: NomenclatoareMF_20261001.xml (issued 2026-10-01), the official SIUI
// nomenclature distributed by CAS Municipiului București,
// https://www.casmb.ro/casmb_nomenclatoare_siui. 104 categories, 80 in force;
// expired ones (coasigurat 9, the old pensioner codes 4/5/13.1/214/215/307/
// 311/312, PNS 23, Ukraine 425/426, …) are left out. Legal context: Legea
// 95/2006 art. 224–225 as amended by Legea 141/2025.
//
// `code` is what the record stores (insurance.category), so it matches what
// the SIUI insured check returns. `label` is a short text for patients; the
// legal wording is kept in `official`. Groups follow the CNAS `personState`,
// most common first. Regenerate from a newer file when CNAS publishes one.

export type InsuredCategory = {
  code: string;
  /** CNAS personState (SAL, PENS, COPIL…); "CAS" = forms issued by a health insurance house. */
  state: string;
  group: string;
  label: string;
  official: string;
  validFrom?: string;
  /** "2" = female only (pregnancy). */
  forSex?: string;
  minAge?: number;
  maxAge?: number;
};

export const NOMENCLATOR_SOURCE = "SIUI NomenclatoareMF_20261001.xml";

export const INSURED_CATEGORIES: InsuredCategory[] = [
  {
    "code": "3",
    "state": "SAL",
    "group": "Salariați",
    "label": "venituri din salarii",
    "official": "Persoanele fizice care realizează venituri din salarii şi asimilate salariilor",
    "validFrom": "1950-02-24",
    "minAge": 14
  },
  {
    "code": "224",
    "state": "SAL",
    "group": "Salariați",
    "label": "salariați în construcții",
    "official": "Persoane fizice care realizează venituri din salarii şi asimilate salariilor cu activitate în domeniul construcțiilor ale căror coduri CAEN se regăsesc la art. 60 pct. 5 din Codul fiscal",
    "validFrom": "1950-02-24",
    "minAge": 14
  },
  {
    "code": "225",
    "state": "SAL",
    "group": "Salariați",
    "label": "personal medico-sanitar cu contract de prestări servicii (OUG 3/2021)",
    "official": "Personal medico-sanitar şi auxiliar sanitar care îşi desfăşoară activitatea în baza contractelor de prestări servicii prevăzute de Ordonanţa de urgenţă a Guvernului nr. 3/2021, pentru care se aplică regimul fiscal specific veniturilor asimilate salariilor",
    "validFrom": "2021-01-01",
    "minAge": 18
  },
  {
    "code": "227",
    "state": "SAL",
    "group": "Salariați",
    "label": "salariați în agricultură și industria alimentară",
    "official": "Persoane fizice care realizează venituri din salarii şi asimilate salariilor cu activitate în sectorul agricol si in industria alimentara ale căror coduri CAEN se regăsesc la art. 60 pct. 7 din Codul fiscal",
    "validFrom": "1950-02-24",
    "minAge": 14
  },
  {
    "code": "314",
    "state": "PENS",
    "group": "Pensionari",
    "label": "pensionari",
    "official": "Persoanele fizice care au calitatea de pensionari, pentru veniturile din pensii, precum şi pentru veniturile realizate din drepturi de proprietate intelectuală care nu se încadrează în categoria \"Pensionar de invaliditate\"",
    "validFrom": "2017-02-01",
    "minAge": 18
  },
  {
    "code": "315",
    "state": "PENS",
    "group": "Pensionari",
    "label": "pensionari de invaliditate",
    "official": "Pensionar de invaliditate",
    "validFrom": "2017-02-01",
    "minAge": 18
  },
  {
    "code": "1",
    "state": "COPIL",
    "group": "Copii",
    "label": "copil sub 18 ani",
    "official": "Copil până la vârsta de 18 ani",
    "validFrom": "1999-04-24",
    "minAge": 0,
    "maxAge": 18
  },
  {
    "code": "2",
    "state": "COPIL",
    "group": "Copii",
    "label": "copil în plasament sau încredințat",
    "official": "Copil încredințat sau dat in plasament unui serviciu public specializat ori unui organism privat autorizat",
    "validFrom": "1999-04-24",
    "minAge": 0,
    "maxAge": 18
  },
  {
    "code": "7",
    "state": "ELEV",
    "group": "Elevi și studenți",
    "label": "tineri 18–26 ani, elevi, ucenici sau studenți",
    "official": "Tineri cu vârsta 18 - 26 ani, dacă sunt elevi, inclusiv absolvenţii de liceu, până la începerea anului universitar, dar nu mai mult de 3 luni de la terminarea studiilor, ucenici sau studenţi, precum şi persoanele care urmează modulul instruirii individuale, pe baza cererii lor, pentru a deveni soldaţi sau gradaţi profesionişti",
    "validFrom": "1999-04-24",
    "minAge": 18,
    "maxAge": 26
  },
  {
    "code": "22",
    "state": "GRAV",
    "group": "Gravide și lăuze",
    "label": "femeie însărcinată sau lăuză",
    "official": "Femei însărcinate sau lăuze",
    "validFrom": "1999-04-24",
    "forSex": "2",
    "minAge": 18
  },
  {
    "code": "8",
    "state": "HAND",
    "group": "Persoane cu handicap",
    "label": "persoană cu handicap",
    "official": "Persoanele cu handicap, pentru veniturile obţinute în baza Legii nr. 448/2006, republicată, cu modificările şi completările ulterioare.",
    "validFrom": "1999-04-24",
    "minAge": 18
  },
  {
    "code": "6",
    "state": "SOM",
    "group": "Șomeri",
    "label": "indemnizație de șomaj",
    "official": "Persoanele care beneficiază de indemnizaţie de şomaj sau, după caz, de alte drepturi de protecţie socială care se acordă din bugetul asigurărilor pentru şomaj, potrivit legii, pentru aceste drepturile băneşti",
    "validFrom": "1999-04-24",
    "minAge": 16
  },
  {
    "code": "14",
    "state": "AJSOC",
    "group": "Venit minim de incluziune",
    "label": "beneficiar de venit minim de incluziune",
    "official": "Persoanele fizice care beneficiază de venit minim de incluziune potrivit Legii nr. 196/2016 privind venitul minim de incluziune, cu modificările şi completările ulterioare",
    "validFrom": "1999-04-24",
    "minAge": 18
  },
  {
    "code": "34",
    "state": "CC2",
    "group": "Concediu pentru creșterea copilului",
    "label": "concediu de acomodare sau pentru creșterea copilului",
    "official": "Persoanele care se află în concediu de acomodare, cf.Legii nr. 273/2004 privind procedura adopţiei, rep., cu modif. şi complet. ulter., în concediu pt. creşterea copilului cf. preved. art. 2 şi art. 31 din OUG nr. 111/2010 privind concediul şi indemniz.",
    "validFrom": "2005-07-11",
    "minAge": 17
  },
  {
    "code": "113",
    "state": "PNS",
    "group": "Programe naționale de sănătate",
    "label": "afecțiuni oncologice (program național)",
    "official": "Persoane cu afecţiuni oncologice beneficiari de programe naţionale de sănătate, până la vindecarea respectivei afecţiuni, în condiţiile Legii nr. 293/2022 pentru prevenirea şi combaterea cancerului",
    "validFrom": "2026-01-01",
    "minAge": 18
  },
  {
    "code": "114",
    "state": "PNS",
    "group": "Programe naționale de sănătate",
    "label": "afecțiuni incluse în programe naționale, fără venituri",
    "official": "Persoane cu afecţiuni incluse în PNS, cu excepţia celor prevăzuţi la alin. (1) lit. f), care nu realizează venituri dintre cele prevăzute la art. 155 alin. (1) Cod Fiscal, asigurați numai pentru programele de sănătate ai căror beneficiari sunt, până la vindecarea respectivei afecțiuni",
    "validFrom": "2026-01-01",
    "minAge": 18
  },
  {
    "code": "115",
    "state": "PNS",
    "group": "Programe naționale de sănătate",
    "label": "program HIV/SIDA sau tuberculoză, fără venituri",
    "official": "Persoane înrolate în Programul naţional de prevenire, supraveghere şi control al infecţiei HIV/SIDA, respectiv în Programul național al tuberculozei,care nu realizează venituri dintre cele prevăzute la art. 155 alin. (1) Cod Fiscal, până la vindecarea respectivei afecțiuni",
    "validFrom": "2026-01-01",
    "minAge": 18
  },
  {
    "code": "16",
    "state": "PLDIR",
    "group": "Alte venituri (independente, agricole, chirii…)",
    "label": "venituri din activități independente (PFA)",
    "official": "Persoane cu venituri din activități independente",
    "validFrom": "1998-01-01",
    "minAge": 16
  },
  {
    "code": "17",
    "state": "PLDIR",
    "group": "Alte venituri (independente, agricole, chirii…)",
    "label": "venituri agricole, silvicultură, piscicultură",
    "official": "Persoane cu venituri din activităţi agricole, silvicultură şi piscicultură",
    "validFrom": "1998-01-01",
    "minAge": 16
  },
  {
    "code": "25",
    "state": "PLDIR",
    "group": "Alte venituri (independente, agricole, chirii…)",
    "label": "lucrători migranți cu domiciliul în România",
    "official": "LUCRATORI MIGRANTI, CU DOMICILIUL SAU RESEDINTA IN ROMANIA",
    "validFrom": "1980-02-23"
  },
  {
    "code": "26",
    "state": "PLDIR",
    "group": "Alte venituri (independente, agricole, chirii…)",
    "label": "venituri din chirii",
    "official": "Persoane cu venituri din cedarea folosinţei bunurilor (chirii)",
    "validFrom": "1997-07-25"
  },
  {
    "code": "27",
    "state": "PLDIR",
    "group": "Alte venituri (independente, agricole, chirii…)",
    "label": "venituri din investiții",
    "official": "Persoane cu venituri din investiţi",
    "validFrom": "1997-07-25"
  },
  {
    "code": "28",
    "state": "PLDIR",
    "group": "Alte venituri (independente, agricole, chirii…)",
    "label": "drepturi de proprietate intelectuală (D112)",
    "official": "Persoane cu venituri din drepturi de proprietate intelectuala-D112",
    "validFrom": "1997-07-25"
  },
  {
    "code": "32",
    "state": "PLDIR",
    "group": "Alte venituri (independente, agricole, chirii…)",
    "label": "persoane fără venituri care plătesc CASS (art. 180 Cod fiscal)",
    "official": "Persoanele fizice potrivit art. 180 alin.(c)din legea 227/2015 privind Codul fiscal, cu modificările și completările ulterioare",
    "validFrom": "1990-01-01",
    "minAge": 18
  },
  {
    "code": "211",
    "state": "PLDIR",
    "group": "Alte venituri (independente, agricole, chirii…)",
    "label": "venituri din alte surse (art. 114 Cod fiscal)",
    "official": "Alte surse, astfel cum sunt prevăzute la art. 114 Cod Fiscal",
    "validFrom": "2013-01-01"
  },
  {
    "code": "213",
    "state": "PLDIR",
    "group": "Alte venituri (independente, agricole, chirii…)",
    "label": "arendă, cu reținere la sursă a impozitului",
    "official": "Persoane fizice care realizează venituri din arendarea bunurilor agricole în regim de reţinere la sursă a impozitului pe venit, pentru care plătitorul de venit are obligaţia reţinerii la sursă a contribuţiilor individuale de asigurări sociale de sănătate potrivit art.174 alin(1) lit.d) din Legea 227/2015 , cu modificările şi completările ulterioare-D112",
    "validFrom": "2014-01-01",
    "minAge": 16
  },
  {
    "code": "217",
    "state": "PLDIR",
    "group": "Alte venituri (independente, agricole, chirii…)",
    "label": "contracte de activitate sportivă (D112)",
    "official": "Persoane fizice cu venituri in baza contractelor de activitate sportiva-D112",
    "validFrom": "2018-01-01"
  },
  {
    "code": "218",
    "state": "PLDIR",
    "group": "Alte venituri (independente, agricole, chirii…)",
    "label": "asocieri cu o persoană juridică (D112)",
    "official": "Persoane fizice cu venituri din asocieri cu o persoana juridica-D112",
    "validFrom": "2018-01-01"
  },
  {
    "code": "219",
    "state": "PLDIR",
    "group": "Alte venituri (independente, agricole, chirii…)",
    "label": "arendă, fără reținerea contribuției la sursă (D212)",
    "official": "Persoane fizice care realizează venituri din arenda bunurilor agricole în regim de reţinere la sursă a impozitului pe venit, pentru care plătitorul de venit nu are obligaţia reţinerii la sursă a contribuţiilor individuale de asigurări sociale de sănătate potrivit codului fiscal cu modificarile si completarile ulterioare-D212",
    "validFrom": "2018-01-01",
    "minAge": 16
  },
  {
    "code": "220",
    "state": "PLDIR",
    "group": "Alte venituri (independente, agricole, chirii…)",
    "label": "contracte de activitate sportivă (D212)",
    "official": "Persoane fizice cu venituri in baza contractelor de activitate sportiva-D212",
    "validFrom": "2018-01-01"
  },
  {
    "code": "221",
    "state": "PLDIR",
    "group": "Alte venituri (independente, agricole, chirii…)",
    "label": "asocieri cu o persoană juridică (D212)",
    "official": "Persoane fizice cu venituri din asocieri cu o persoană juridică-D212",
    "validFrom": "2018-01-01"
  },
  {
    "code": "222",
    "state": "PLDIR",
    "group": "Alte venituri (independente, agricole, chirii…)",
    "label": "drepturi de proprietate intelectuală (D212)",
    "official": "Persoane cu venituri din drepturi de proprietate intelectuala-D212",
    "validFrom": "2018-01-01"
  },
  {
    "code": "223",
    "state": "PLDIR",
    "group": "Alte venituri (independente, agricole, chirii…)",
    "label": "declarația unică, fără categoria venitului",
    "official": "Persoane fizice care realizează venituri, altele decât cele din salarii şi asimilate salariilor, care depun Declarația unică în vederea plăţii contribuţiei de asigurări sociale de sănătate, fără să identifice categoria venitului/veniturilor -D212",
    "validFrom": "2018-01-01"
  },
  {
    "code": "226",
    "state": "PLDIR",
    "group": "Alte venituri (independente, agricole, chirii…)",
    "label": "personal medico-sanitar, contracte de prestări servicii (OG 3/2021)",
    "official": "Personal medico-sanitar şi auxiliar sanitar în baza contractelor de prestări servicii prevăzute de OG nr. 3/2021, pentru care se aplică regimul fiscal specific veniturilor asimilate salariilor, asigurat în sist proprii de asig soc şi care nu are obligaţia asigurării în sistemul public de pensii",
    "validFrom": "2021-01-01",
    "minAge": 18
  },
  {
    "code": "230",
    "state": "PLDIR",
    "group": "Alte venituri (independente, agricole, chirii…)",
    "label": "venituri de la art. 155 lit. c)–h) Cod fiscal",
    "official": "Persoane cu venituri prevazute la art. 155 alin.(1) lit. c)-h) din Codul Fiscal",
    "validFrom": "2025-01-01",
    "minAge": 18
  },
  {
    "code": "231",
    "state": "PLDIR",
    "group": "Alte venituri (independente, agricole, chirii…)",
    "label": "venituri pentru care nu se datorează CASS",
    "official": "Persoane cu venituri de natura celor prevazute la art. 155 din Codul Fiscal, pentru care nu se datoreaza CASS",
    "validFrom": "2025-01-01",
    "minAge": 18
  },
  {
    "code": "232",
    "state": "PLDIR",
    "group": "Alte venituri (independente, agricole, chirii…)",
    "label": "persoane prevăzute la art. 182¹ Cod fiscal",
    "official": "Persoanele fizice potrivit art. 182^1 din legea 227/2015 privind Codul fiscal, cu modificările și completările ulterioare",
    "validFrom": "2025-08-01",
    "minAge": 18
  },
  {
    "code": "11",
    "state": "VET",
    "group": "Veterani de război",
    "label": "veteran de război (Legea 44/1994)",
    "official": "PERSOANE ALE CAROR DREPTURI SUNT STABILITE PRIN LEGEA NR.44/1994 PRIVIND VETERANII DE RAZBOI PRECUM SI UNELE DREPTURI ALE INVALIZILOR SI VADUVELOR DE RAZBOI, REPUBLICATA, CU MODIF. SI COMPL.ULTERIOARE",
    "validFrom": "1999-04-24",
    "minAge": 18
  },
  {
    "code": "12.1",
    "state": "REV",
    "group": "Revoluționari",
    "label": "revoluționar (Legea 341/2004)",
    "official": "Persoanele prevăzute în Legea recunoştinţei pentru victoria Revoluţiei Române din Decembrie 1989, pentru revolta muncitorească anticomunistă de la Braşov din noiembrie 1987 şi pentru revolta muncitorească anticomunistă din Valea Jiului–Lupeni - august 1977 nr. 341/2004, cu modificările şi completările ulterioare",
    "validFrom": "2011-02-01",
    "minAge": 18
  },
  {
    "code": "10",
    "state": "PPMP",
    "group": "Persecutați politic",
    "label": "persecutat politic (Decretul-lege 118/1990)",
    "official": "PERSOANE ALE CAROR DREPTURI SUNT STABILITE PRIN DECRET LEGE NR. 118/1990 REPUBLICAT MODIFICAT PRIN O.G. 105/1999, APROBATA PRIN LEGEA NR. 189/2000",
    "validFrom": "1999-04-24",
    "minAge": 18
  },
  {
    "code": "19",
    "state": "PPMP",
    "group": "Persecutați politic",
    "label": "persoane prevăzute de Legea 309/2002",
    "official": "PERSOANE ALE CAROR DREPTURI SUNT STABILITE PRIN LEGEA 309/2002",
    "validFrom": "1999-04-24",
    "minAge": 18
  },
  {
    "code": "15.1",
    "state": "PL",
    "group": "Persoane private de libertate",
    "label": "pedeapsă privativă de libertate sau arest preventiv",
    "official": "Persoane ce execută o pedeapsă privativă de libertate sau se află în arest preventiv în unităţile penitenciare, precum şi persoanele care se află în executarea unei măsuri educative ori de siguranţă privative de libertate",
    "validFrom": "2011-02-01",
    "minAge": 14
  },
  {
    "code": "24.1",
    "state": "PEVTP",
    "group": "Persoane reținute și victime ale traficului",
    "label": "reținuți în centre de reținere și arest preventiv",
    "official": "Persoanele reţinute, arestate sau deţinute care se află în centrele de reţinere şi arestare preventivă, străinii aflaţi în centrele de cazare în vederea returnării ori expulzării, precum şi cei care sunt victime ale traficului de persoane, care se află în timpul procedurilor necesare stabilirii identităţii şi sunt cazaţi în centrele special",
    "validFrom": "2011-02-01"
  },
  {
    "code": "24.2",
    "state": "PEVTP",
    "group": "Persoane reținute și victime ale traficului",
    "label": "victimă a traficului de persoane (cel mult 12 luni)",
    "official": "Persoanele cetateni români, care sunt victime ale traficului de persoane, pentru o perioada de cel mult 12 luni",
    "validFrom": "2011-02-01"
  },
  {
    "code": "18",
    "state": "ALTE2",
    "group": "Alte categorii",
    "label": "instituționalizat în centre fără medic",
    "official": "PERSOANE INSTITUTIONALIZATE IN CENTRE DE INGRIJIRE SI ASISTENTA CARE NU AU MEDIC INCADRAT",
    "validFrom": "2008-01-01"
  },
  {
    "code": "20",
    "state": "ALTE2",
    "group": "Alte categorii",
    "label": "tineri sub 26 ani din sistemul de protecție a copilului",
    "official": "TINERII CU VARSTA DE PANA LA 26 ANI, CARE PROVIN DIN SISTEMUL DE PROTECTIE A COPILULUI SI NU REALIZEAZA VENITURI DIN MUNCA SAU NU SUNT BENEFICIARE DE AJUTOR SOCIAL ACORDAT IN TEMEIUL LEGII 416/2001",
    "validFrom": "1999-04-24",
    "minAge": 17,
    "maxAge": 26
  },
  {
    "code": "33",
    "state": "ALTE2",
    "group": "Alte categorii",
    "label": "străini cu protecție (azil, Legea 122/2006)",
    "official": "Străinii cărora li s-a acordat una dintre formele de protecţie stabilită de Legea nr. 122/2006 privind azilul în România",
    "validFrom": "2009-04-01"
  },
  {
    "code": "36",
    "state": "ALTE2",
    "group": "Alte categorii",
    "label": "magistrați înlăturați din justiție (Legea 51/1993)",
    "official": "Persoanele ale căror drepturi sunt stabilite prin Legea nr.51/1993 privind acordarea unor drepturi magistraţilor care au fost înlăturaţi din justiţie pt considerente politice în per 1945-1989",
    "validFrom": "2011-01-01"
  },
  {
    "code": "37",
    "state": "ALTE2",
    "group": "Alte categorii",
    "label": "studenți-doctoranzi",
    "official": "Studenţi-doctoranzi scutiţi de plata contribuţiei, prevăzuţi la art. 164 din Legea educaţiei naţionale nr. 1/2011, cu modificările şi completările ulterioare",
    "validFrom": "2012-08-01",
    "minAge": 22
  },
  {
    "code": "111",
    "state": "ALTE2",
    "group": "Alte categorii",
    "label": "persoane prevăzute de OUG 158/2005 (art. 1, 23, 32)",
    "official": "Persoane prevazute la art.1 alin.2 sau art.23 alin. 3 sau art 32 din OUG 158/2005",
    "validFrom": "2011-01-01"
  },
  {
    "code": "112",
    "state": "ALTE2",
    "group": "Alte categorii",
    "label": "voluntari în servicii de urgență",
    "official": "Voluntarii care îşi desfăşoară activitatea în cadrul serviciilor de urgenţă voluntare, în baza contractului de voluntariat, pe perioada participării la intervenţii de urgenţă sau a pregătirii în vederea participării la acestea, conform prevederilor Ordonanţei Guvernului nr. 88/2001 privind înfiinţarea, organizarea şi funcţionarea serviciilor publice comunitare pentru situaţii de urgenţă, aprobată cu modificări şi completări prin Legea nr. 363/2002, cu modificările şi completările ulterioare.",
    "validFrom": "2018-07-26",
    "minAge": 18
  },
  {
    "code": "212",
    "state": "ALTE2",
    "group": "Alte categorii",
    "label": "persoane prevăzute de OUG 158/2005 (concedii medicale)",
    "official": "Persoane prevazute la art.1 alin.2 sau art.23 alin. 3 sau art 32 din OUG 158/2005",
    "validFrom": "2014-12-02"
  },
  {
    "code": "216",
    "state": "ALTE2",
    "group": "Alte categorii",
    "label": "indemnizație pentru accident de muncă sau boală profesională",
    "official": "Persoane preluate în plata indemnizaţiilor pentru incapacitate temporară de muncă ca urmare a unui accident de muncă sau a unei boli profesionale de catre CNPP prin casele teritoriale/sectoriale de pensii",
    "validFrom": "2016-01-01"
  },
  {
    "code": "228",
    "state": "ALTE2",
    "group": "Alte categorii",
    "label": "donator de celule stem hematopoietice",
    "official": "Donatorii de celule stem hematopoietice care au donat pentru un pacient neînrudit sau înrudit, pentru o perioadă de 10 ani de la donare",
    "validFrom": "2025-06-01",
    "minAge": 18
  },
  {
    "code": "229",
    "state": "ALTE2",
    "group": "Alte categorii",
    "label": "prestatori casnici (tichete de activități casnice)",
    "official": "Prestatorii casnici care utilizează şi preschimbă în bani, cel puţin 85 de tichete de activităţi casnice, lunar",
    "validFrom": "2024-01-01",
    "minAge": 16
  },
  {
    "code": "37.1",
    "state": "ALTE3",
    "group": "Pacienți din UE / SEE / Elveția",
    "label": "formular european E106 / S1",
    "official": "Pacienţii din statele membre ale Uniunii Europene/Spaţiului Economic European/Elveţia, beneficiari ai formularelor europene/documentelor europene (E106/S1)",
    "validFrom": "2013-04-01"
  },
  {
    "code": "37.2",
    "state": "ALTE3",
    "group": "Pacienți din UE / SEE / Elveția",
    "label": "formular european E109 / S1",
    "official": "Pacienţii din statele membre ale Uniunii Europene/Spaţiului Economic European/Elveţia, beneficiari ai formularelor europene (E109/S1)",
    "validFrom": "2013-04-01"
  },
  {
    "code": "37.3",
    "state": "ALTE3",
    "group": "Pacienți din UE / SEE / Elveția",
    "label": "formular european E120 / S1",
    "official": "Pacienţii din statele membre ale Uniunii Europene/Spaţiului Economic European/Elveţia, beneficiari ai formularelor europene/documentelor europene (E120/S1)",
    "validFrom": "2013-04-01"
  },
  {
    "code": "37.4",
    "state": "ALTE3",
    "group": "Pacienți din UE / SEE / Elveția",
    "label": "formular european E121 / S1",
    "official": "Pacienţii din statele membre ale Uniunii Europene/Spaţiului Economic European/Elveţia, beneficiari ai formularelor europene/documentelor europene (E121/S1)",
    "validFrom": "2013-04-01"
  },
  {
    "code": "409",
    "state": "ACORD",
    "group": "Acorduri internaționale",
    "label": "Quebec, formular QUE/ROU 106",
    "official": "Pacienții din Quebec, beneficiari ai formularelor QUE/ROU 106",
    "validFrom": "2017-02-01"
  },
  {
    "code": "410",
    "state": "ACORD",
    "group": "Acorduri internaționale",
    "label": "Turcia, formular TR/R 3",
    "official": "Pacienții din Turcia, beneficiari ai formularelor TR/R 3",
    "validFrom": "2017-02-01"
  },
  {
    "code": "411",
    "state": "ACORD",
    "group": "Acorduri internaționale",
    "label": "Turcia, formular TR/R 4",
    "official": "Pacienții din Turcia, beneficiari ai formularelor TR/R 4",
    "validFrom": "2017-02-01"
  },
  {
    "code": "412",
    "state": "ACORD",
    "group": "Acorduri internaționale",
    "label": "Turcia, formular TR/R 6",
    "official": "Pacienții din Turcia, beneficiari ai formularelor TR/R 6",
    "validFrom": "2017-02-01"
  },
  {
    "code": "418",
    "state": "ACORD",
    "group": "Acorduri internaționale",
    "label": "Turcia, formular TR/R 5",
    "official": "Pacienţii din TURCIA, beneficiari ai formularelor TR/R 5",
    "validFrom": "2019-07-01"
  },
  {
    "code": "422",
    "state": "ACORD",
    "group": "Acorduri internaționale",
    "label": "Serbia, formular SRB/RO 106",
    "official": "Pacienţii din SERBIA, beneficiari ai formularelor SRB/RO 106",
    "validFrom": "2019-07-01"
  },
  {
    "code": "423",
    "state": "ACORD",
    "group": "Acorduri internaționale",
    "label": "Serbia, formular SRB/RO 109",
    "official": "Pacienţii din SERBIA, beneficiari ai formularelor SRB/RO 109",
    "validFrom": "2019-07-01"
  },
  {
    "code": "424",
    "state": "ACORD",
    "group": "Acorduri internaționale",
    "label": "Serbia, formular SRB/RO 121",
    "official": "Pacienţii din SERBIA, beneficiari ai formularelor SRB/RO 121",
    "validFrom": "2019-07-01"
  },
  {
    "code": "405",
    "state": "CAS",
    "group": "Formulare eliberate de casa de asigurări",
    "label": "formular E106 / S1",
    "official": "Beneficiari ai formularelor europene/documentelor europene(E106/S1)eliberate de casa de asigurari de sanatate",
    "validFrom": "2014-12-02"
  },
  {
    "code": "406",
    "state": "CAS",
    "group": "Formulare eliberate de casa de asigurări",
    "label": "formular E109 / S1",
    "official": "Beneficiari ai formularelor europene/documentelor europene(E109/S1)eliberate de casa de asigurari de sanatate",
    "validFrom": "2014-12-02"
  },
  {
    "code": "407",
    "state": "CAS",
    "group": "Formulare eliberate de casa de asigurări",
    "label": "formular E120 / S1",
    "official": "Beneficiari ai formularelor europene/documentelor europene(E120/S1)eliberate de casa de asigurari de sanatate",
    "validFrom": "2014-12-02"
  },
  {
    "code": "408",
    "state": "CAS",
    "group": "Formulare eliberate de casa de asigurări",
    "label": "formular E121 / S1",
    "official": "Beneficiari ai formularelor europene/documentelor europene(E121/S1)eliberate de casa de asigurari de sanatate",
    "validFrom": "2014-12-02"
  },
  {
    "code": "413",
    "state": "CAS",
    "group": "Formulare eliberate de casa de asigurări",
    "label": "formular ROU/QUE 106",
    "official": "Beneficiari ai formularelor ROU/QUE 106 eliberate de casa de asigurări de sănătate",
    "validFrom": "2017-02-01"
  },
  {
    "code": "414",
    "state": "CAS",
    "group": "Formulare eliberate de casa de asigurări",
    "label": "formular R/TR 3",
    "official": "Beneficiari ai formularelor R/TR 3 eliberate de casa de asigurări de sănătate",
    "validFrom": "2017-02-01"
  },
  {
    "code": "415",
    "state": "CAS",
    "group": "Formulare eliberate de casa de asigurări",
    "label": "formular R/TR 4",
    "official": "Beneficiari ai formularelor R/TR 4 eliberate de casa de asigurări de sănătate",
    "validFrom": "2017-02-01"
  },
  {
    "code": "416",
    "state": "CAS",
    "group": "Formulare eliberate de casa de asigurări",
    "label": "formular R/TR 6",
    "official": "Beneficiari ai formularelor R/TR 6 eliberate de casa de asigurări de sănătate",
    "validFrom": "2017-02-01"
  },
  {
    "code": "417",
    "state": "CAS",
    "group": "Formulare eliberate de casa de asigurări",
    "label": "formular R/TR 5",
    "official": "Beneficiari ai formularelor R/TR 5 eliberate de casa de asigurari de sanatate",
    "validFrom": "2019-07-01"
  },
  {
    "code": "419",
    "state": "CAS",
    "group": "Formulare eliberate de casa de asigurări",
    "label": "formular RO/SRB 106",
    "official": "Beneficiari ai formularelor RO/SRB 106 eliberate de casa de asigurari de sanatate",
    "validFrom": "2019-07-01"
  },
  {
    "code": "420",
    "state": "CAS",
    "group": "Formulare eliberate de casa de asigurări",
    "label": "formular RO/SRB 109",
    "official": "Beneficiari ai formularelor RO/SRB 109 eliberate de casa de asigurari de sanatate",
    "validFrom": "2019-07-01"
  },
  {
    "code": "421",
    "state": "CAS",
    "group": "Formulare eliberate de casa de asigurări",
    "label": "formular RO/SRB 121",
    "official": "Beneficiari ai formularelor RO/SRB 121 eliberate de casa de asigurari de sanatate",
    "validFrom": "2019-07-01"
  },
  {
    "code": "PDT",
    "state": "PDT",
    "group": "Plecați din țară",
    "label": "plecat din țară",
    "official": "PLECAT DIN TARA",
    "validFrom": "1990-01-01"
  }
];

/** The select options a form field offers: «Grup: etichetă», value = CNAS code. */
export function insuredCategoryOptions(): { value: string; label: string }[] {
  return INSURED_CATEGORIES.map((c) => ({ value: c.code, label: `${c.group}: ${c.label}` }));
}

export function insuredCategoryLabel(code: string | null | undefined): string | null {
  if (!code) return null;
  const c = INSURED_CATEGORIES.find((x) => x.code === code);
  return c ? `${c.group}: ${c.label}` : code;
}

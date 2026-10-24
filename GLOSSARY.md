# NeuralMed

Platformă pentru cabinetele medicale private din România: programări, recepție AI la telefon, fișa pacientului, formulare, portalul pacientului și asistentul medicului. Cu pacienții comunică doar prin portal și email.

## Cabinet și oameni

**Cabinet** (`practice`):
Organizația medicală care folosește NeuralMed. Datele unui cabinet nu sunt vizibile altui cabinet.
_Avoid_: clinică, practică

**Membru** (`member`):
O persoană care lucrează într-un Cabinet și are cont în aplicație. Are un rol (Medic, Asistentă, Recepție sau fără rol) și poate fi, în plus, Admin.
_Avoid_: utilizator, angajat

**Personal clinic**:
Membrii cu rol de Medic sau Asistentă. Doar ei văd Datele clinice.

**Recepție** (rol):
Membrul care se ocupă de programări și de primirea pacienților, fără acces la Datele clinice. Un Admin fără rol clinic are aceleași drepturi asupra pacienților ca Recepția.
_Avoid_: recepționer, secretariat

**Recepția AI**:
Agentul care răspunde pacienților la telefon în numele Cabinetului. Nu e un Membru.
_Avoid_: robot, bot

## Pacient

**Pacient** (`patient`):
O persoană înregistrată la un Cabinet. Același om care merge la două cabinete înseamnă doi Pacienți, câte unul în fiecare Cabinet.
_Avoid_: client, pacient global

**Fișa pacientului**:
Tot ce ține un Cabinet despre un Pacient: Date de identitate și Date clinice.
_Avoid_: dosar, profil

**Date de identitate**:
Partea din Fișă despre cine e Pacientul și cum îl contactăm: nume, CNP, data nașterii, sex, telefon, email, adresă, act de identitate, asigurare.
_Avoid_: date demografice, date personale

**Date clinice**:
Partea din Fișă care descrie sănătatea Pacientului: note de vizită, rețete, analize, diagnostice, alergii, medicație, istoric, documente medicale, răspunsurile la formulare.
_Avoid_: date medicale (ca termen separat)

**Aparținător**:
Adultul care răspunde pentru un Pacient minor (sau care are grijă de un Pacient fără telefon): îl programează, primește mesajele și completează formularele în numele lui.
_Avoid_: tutore (ca termen general), părinte, însoțitor

**Câmpuri minime**:
Prenumele, numele, telefonul și emailul (al Pacientului sau al Aparținătorului): singurele cerute ca să existe un Pacient, oricare ar fi intrarea. Singura excepție e un Pacient marcat „Fără email”, care nu are cont și nu primește nimic automat.

**Potrivirea pacientului**:
Decizia că o persoană care intră acum (la telefon, în calendar, la ușă) este un Pacient pe care Cabinetul îl are deja.
_Avoid_: deduplicare, matching

**Propunere de modificare** (`patient_proposed_update`):
O schimbare a Fișei venită din afara Cabinetului (de la Pacient prin formulare sau portal, ori de la Recepția AI), care se aplică doar după ce un Membru o acceptă.
_Avoid_: declarație, propunere de actualizare

**Posibil duplicat**:
Semnul pus pe un Pacient care seamănă cu alt Pacient al aceluiași Cabinet și ar putea fi același om. Îl pune sistemul sau un Membru.

**Unirea fișelor**:
Contopirea a doi Pacienți ai aceluiași Cabinet, care s-au dovedit același om, într-unul singur: Fișa principală. Nu se poate anula.
_Avoid_: merge, combinare, deduplicare

**Fișa principală**:
Pacientul care rămâne după Unirea fișelor; celălalt dispare, iar tot ce avea trece la el.

**Portalul pacientului**:
Locul din NeuralMed unde Pacientul își vede și își gestionează Programările, formularele, Fișa și Mesajele cu Cabinetul. Orice comunicare cu Pacientul pleacă de aici; emailul doar o anunță.
_Avoid_: aplicația pacientului, dosarul meu

**Mesaj**:
Un text scris liber între Pacient și Recepția Cabinetului, în Portalul pacientului, pentru chestiuni administrative. Nu e un canal pentru întrebări sau date clinice.
_Avoid_: chat, conversație WhatsApp

**Cont de pacient**:
Contul unei persoane în Portalul pacientului. O persoană are un singur Cont de pacient, legat de toți Pacienții care o reprezintă și de cei pentru care e Aparținător, în orice Cabinet. Îl creează Cabinetul la înregistrarea Pacientului sau persoana însăși.
_Avoid_: pacient global, utilizator, cont de portal

**Persoană în grijă**:
Un Pacient legat de un Cont de pacient prin Aparținătorul lui, nu prin el însuși.
_Avoid_: dependent, membru de familie

**Notă de la medic**:
Un text pe care Medicul îl scrie sau îl aprobă pentru Pacient și care apare în Fișa din Portalul pacientului. Poate conține Date clinice; nu e un Mesaj.
_Avoid_: mesaj de follow-up, mesaj WhatsApp

**Legarea contului**:
Asocierea unui Cont de pacient cu un Pacient dintr-un Cabinet, după emailul verificat al contului. Legarea nu mută date între Cabinete.
_Avoid_: binding, asociere

## Programare

**Programare** (`appointment`):
O oră rezervată unui Pacient la un Medic.
_Avoid_: rezervare, consultație

**Canal** (al Programării):
Pe unde a venit Programarea: telefon (Recepția AI), personal (Membru), portal, direct.

**Teleconsultație**:
O Programare care se ține pe video în Portalul pacientului, plătită de Pacient prin platformă. Conversația din ea e cu Medicul și conține Date clinice; nu e un Mesaj.
_Avoid_: consultație online, call, video-consult

**Taxa de serviciu**:
Suma pe care Pacientul o plătește platformei la o Teleconsultație, separat de tariful Medicului.
_Avoid_: comision (când plătește Pacientul), taxă de rezervare

**Venit direct**:
Un Pacient care vine la Cabinet fără Programare și primește pe loc o Programare cu Canalul „direct”.
_Avoid_: walk-in, fără programare

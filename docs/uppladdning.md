# Uppladdning av videor – kontrakt mellan frontend och backend

Det här dokumentet beskriver hur ArcadaTubes frontend laddar upp föreläsningsvideor. Det riktar sig till den som bygger den riktiga backenden. `api/upload.php` är en **referensimplementation** som följer kontraktet, så att uppladdningen går att visa och testa. Den är inte tänkt för drift som den är (se [Krav på den riktiga backenden](#krav-på-den-riktiga-backenden)).

## Varför i bitar?

Föreläsningar kan vara upp till två timmar långa och flera GB stora. PHP tillåter som standard bara 8 MB per anrop (`post_max_size`), och på ett delat webbhotell som people.arcada.fi går gränsen sällan att höja. Därför delar webbläsaren filen i bitar och skickar dem en i taget. Servern lägger till bitarna i en temporär fil och svarar med hur många byte den har tagit emot. Om uppladdningen avbryts (nätverket, en stängd flik eller en paus) fortsätter klienten från den positionen.

## Flödet

```
Frontend (app/src/upload.js)                 Backend (api/upload.php)
──────────────────────────────               ─────────────────────────────────
1. POST upload.php  {fil + föreläsning}  ──▶  kontrollerar uppgifterna, skapar id
                                         ◀──  201 { id, chunkSize, received: 0 }
2. POST upload.php?id=…&offset=0  [bit]  ──▶  lägger till biten
                                         ◀──  200 { received }
   … samma sak för varje bit …
   POST upload.php?id=…&offset=N  [sista] ──▶  kontrollerar filen, sparar den, skapar föreläsningen
                                         ◀──  200 { received, done: true, lecture }

Vid fortsättning:  GET upload.php?id=…   ──▶  ◀── 200 { id, size, received, chunkSize }
Vid avbrott:       DELETE upload.php?id=… ──▶  ◀── 200 { deleted: true }
```

## Anropen

### 1. Starta: `POST upload.php`

Kropp (`application/json`):

```json
{
  "fileName": "forelasning-3.mp4",
  "size": 4294967296,
  "title": "Föreläsning 3: Prestanda",
  "courseId": "c1",
  "week": 3,
  "description": "…",
  "status": "utkast",
  "duration": 6840,
  "thumbnail": "data:image/jpeg;base64,/9j/4AAQ…"
}
```

- `status` är `utkast` eller `publicerad`.
- `duration` (sekunder) läses ur filens metadata i webbläsaren innan uppladdningen. Den kan saknas.
- `thumbnail` är videons första bild som en JPEG-data-URL, högst 640 px bred (`app/src/videoProbe.js`). Webbläsaren ritar bilden på en `canvas`, eftersom servern inte kodar om video och inte har ffmpeg. Fältet kan saknas, till exempel om webbläsaren inte kan avkoda videon. Servern kontrollerar att innehållet börjar som en JPEG (`FF D8 FF`) och är högst 1 MB, och sparar bilden med samma slumpade namn som videon (`uploads/<namn>.jpg`). En ogiltig miniatyr ger `422` med `fields.thumbnail`.
- Uppgifterna kontrolleras **innan** något laddas upp, så att läraren inte väntar på flera GB för att sedan få ett fel.

Svar `201`: `{ "id": "32 hex-tecken", "chunkSize": 7549747, "received": 0 }`

Servern bestämmer `chunkSize`. Referensimplementationen använder 90 % av `post_max_size`, högst 8 MB.

### 2. Skicka en bit: `POST upload.php?id=…&offset=N`

Kroppen är bitens rå data (`application/octet-stream`). `offset` är bitens startposition i filen och måste vara lika med det antal byte servern redan har.

- Svar `200` `{ "received": N }` om fler bitar återstår.
- Svar `200` `{ "received": N, "done": true, "lecture": { "id", "courseId", "status" } }` efter sista biten.

### Fortsätta: `GET upload.php?id=…`

Svar `200`: `{ "id", "size", "received", "chunkSize" }`. Frontend sparar `id` i `localStorage` under en nyckel som består av filens namn, storlek och ändringstid. Väljer läraren samma fil igen frågar frontend först hur långt servern har kommit.

### Avbryta: `DELETE upload.php?id=…`

Tar bort det som har kommit fram. Svar `200`: `{ "deleted": true }`.

## Fel

Alla fel har formen `{ "error": "text", "code": "kod", … }`.

| Status | `code` | När | Vad frontend gör |
|---|---|---|---|
| 400 | `empty`, `tooMuch`, `id` | Tom bit, mer data än filens storlek, ogiltigt id | Visar ett fel |
| 403 | `forbidden` | Användaren får inte ladda upp | Visar ett fel |
| 404 | `unknown` | Uppladdningen finns inte eller har gått ut (efter ett dygn) | Glömmer id:t och börjar om nästa gång |
| 409 | `offset` | `offset` stämmer inte med serverns position. Svaret innehåller `received`. | Fortsätter från `received` |
| 413 | `tooLarge`, `chunkTooLarge` | Filen är större än tillåtet (`max` i svaret), eller biten är för stor | Visar största tillåtna storlek |
| 415 | `type` | Inte MP4/WebM, före start eller vid kontroll av innehållet | Visar ett fel och glömmer id:t |
| 422 | `invalid` | Titel, kurs, vecka, synlighet eller miniatyr saknas eller är fel (`fields` i svaret) | Visar ett fel |
| 500 | `save` | Servern får inte skriva i `api/data/tmp/`, `api/data/` eller `uploads/`. Kontrolleras redan vid starten, så att felet inte först syns som `404` på nästa anrop. | Visar att servern inte kan spara. Starten prövas inte om. |
| 507 | `space` | Servern har inte plats för filen | Visar ett fel |
| 5xx | – | Tillfälligt serverfel | Försöker igen upp till fem gånger med allt längre paus |

Nätverksfel behandlas som 5xx. Om ett nytt försök gör att samma bit kommer fram två gånger svarar servern 409, och frontend fortsätter från serverns position. Ingen data skrivs alltså två gånger.

## Miniatyrer i spellistan

Varje föreläsning i `courses.php` och `course.php` har fältet `thumbnail`: adressen till miniatyren, eller `null` om den saknas. Kommande föreläsningar har ingen video och därför ingen miniatyr. Då, och om bilden inte går att hämta, ritar frontend en miniatyr med kursens färg. Videosidan använder miniatyren som `poster`.

Varje föreläsning har också fältet `uploader`: namnet på läraren som laddade upp den, eller `null` för föreläsningar som inte är uppladdade (testdatan). Servern sätter namnet från inloggningen när uppladdningen startar, och användarnamnet sparas som `uploadedBy`. Namnet går alltså inte att ange i anropet. Frontend visar `uploader` på videokorten och videosidan, och kursens lärare om fältet saknas.

Testdatans miniatyrer (`testdata/media/v1.jpg` osv.) togs fram med ffmpeg, tillsammans med demovideorna.

## Skapa en kurs: `POST courses.php`

En kurs är också en spellista. Läraren skapar den i Studio (`#/studio/ny-kurs`) och laddar sedan upp föreläsningar till den.

Kropp (`application/json`):

```json
{
  "name": "Mobilutveckling",
  "code": "IT-2050",
  "description": "…",
  "color": "#364fc7"
}
```

- `name` och `code` krävs. Kurskoden måste vara unik (skiftläget spelar ingen roll), så att kurserna går att skilja åt.
- `color` är en hexkod. Frontend erbjuder bara färger med minst 4,5:1 mot vit text, eftersom kursfärgen är bakgrund till vit text på miniatyrer och avatarer.
- Kursens lärare är den inloggade användaren. Servern sätter `teacher` till namnet från inloggningen (se `me.php`) och `owner` till användarnamnet. Ett `teacher` i anropet ignoreras.

Svar `201`: kursen i samma form som i `courses.php`, med en tom spellista. Fel: `403 forbidden` om användaren inte är lärare och `422 invalid` med `fields` om uppgifterna saknas eller koden redan används. Referensimplementationen sparar kurserna i `api/data/courses.json`, skilt från testdatan.

## Ändra och ta bort: `lecture.php` och `course.php`

Lärare kan redigera och ta bort föreläsningar som har laddats upp och kurser som en lärare har skapat. Testdatan i `testdata/content.json` går inte att ändra. Den finns bara lokalt, för testerna och mätningarna, och laddas inte upp till servern. Utan filen innehåller API:t bara det som lärarna har lagt till. API:t märker varje kurs och föreläsning med `editable` (`true` eller `false`), och frontend visar knapparna bara när den är `true`.

| Anrop | Kropp | Svar |
|---|---|---|
| `PUT lecture.php?id=…` | `{ title, courseId, week, description, status }`, samma regler som vid uppladdning | `200 { id, courseId, status }` |
| `DELETE lecture.php?id=…` | – | `200 { deleted: true }`. Videon och miniatyren tas bort från `uploads/`. |
| `PUT course.php?id=…` | `{ name, code, description, color }`, samma regler som `POST courses.php`. Kursen får behålla sin egen kod. | `200`, kursen med spellistan |
| `DELETE course.php?id=…` | – | `200 { deleted: true, lectures: antal }`. Kursens föreläsningar tas bort, med videor och miniatyrer. |

- Flyttas en föreläsning till en annan kurs eller vecka hamnar den sist där. Videofilen går inte att byta; då laddas en ny föreläsning upp.
- Fel: `403 forbidden` om användaren inte är lärare, `403 readonly` för testdatan, `404 unknown` för ett okänt id, `405 method` för andra metoder och `422 invalid` med `fields` för ofullständiga uppgifter. `500 save` om servern inte får skriva.
- Alla lärare får ändra allt som lärare har lagt till. Den riktiga backenden kan begränsa det till kursens ägare (`owner`) eller den som laddade upp (`uploadedBy`).
- `PUT` och `DELETE` går också att skicka som `POST` med huvudet `X-HTTP-Method-Override: PUT` eller `DELETE`. Appen skickar dem alltid så, också när en uppladdning avbryts. Apache på cgi.arcada.fi (Debian) spärrar andra metoder än `GET`, `POST` och `OPTIONS` i användarnas kataloger, och en äkta `DELETE` fick därför `403` från Apache innan PHP ens kördes. Huvudet ändras bara till `PUT` eller `DELETE`, och bara för `POST`. Ett eget huvud gör att webbläsaren skickar en förfrågan (CORS preflight) före anrop från en annan webbplats, så skyddet mot förfalskade anrop är detsamma som för äkta `PUT` och `DELETE`. Funktionen heter `request_method()` i `api/lib.php`.

## Vem är inloggad: `GET me.php`

Svar `200`: `{ "user": "bistromd", "name": "Dennis Biström", "teacher": true }`. `user` är användarnamnet från Arcadas inloggning, eller `null` utan inloggning. `name` är namnet som sparas när användaren laddar upp eller skapar en kurs: visningsnamnet om inloggningen skickar ett (`displayName`, `cn` eller för- och efternamn, också med prefixen `MELLON_` och `OIDC_CLAIM_`), annars användarnamnet. Lokalt är det `Local developer`. Variabler som börjar med `HTTP_` läses aldrig, eftersom webbläsaren själv kan sätta dem. Frontend visar ”Teacher” uppe till höger och lärarens vyer när `teacher` är `true`, annars ”Student”. Rollen går inte att byta i appen. Svarar servern inte behandlas användaren som student.

Referensimplementationen läser användarnamnet ur `REMOTE_USER`, som Apache sätter efter inloggningen på cgi.arcada.fi, och jämför det med lärarlistan `TEACHERS` i `api/lib.php` (funktionen `teacher_allowed()`). Ett namn som `namn@domän` kortas till `namn`. Utan inloggning räknas bara PHP:s inbyggda utvecklingsserver som lärare (`PHP_SAPI === 'cli-server'`), så att allt går att prova lokalt.

## Användarens data: `userdata.php`

Tittarhistoriken (position i sekunder per föreläsning), de sparade föreläsningarna och prenumerationerna på kurser hör till kontot. De sparas på servern under användarnamnet från inloggningen, så att de följer med mellan enheter. Val som tema, autouppspelning, textning och hastighet hör till enheten och sparas bara i webbläsaren.

| Anrop | Kropp | Svar |
|---|---|---|
| `GET userdata.php` | – | `200 { user, progress: { id: sekunder }, history: [id], saved: [id], subscriptions: [id] }` |
| `POST userdata.php` | Ändringar, till exempel `{ "progress": { "v2": 1140 }, "saved": { "v2": true }, "subscriptions": { "c1": false } }` | `200`, all data efter ändringen |
| `DELETE userdata.php` | – | `200 { deleted: true }`. All data för användaren tas bort. |

- **Ändringar, inte hela listor.** Appen skickar bara det som har ändrats, så att två enheter inte skriver över varandras ändringar. En ny position flyttar föreläsningen först i historiken. En sparad föreläsning hamnar först och en ny prenumeration sist, som i appen.
- **Gränser:** högst 30 föreläsningar i historiken, 1 000 positioner, 500 sparade föreläsningar och 200 prenumerationer. Ett anrop får ha högst 500 ändringar. Ett id börjar med en bokstav och har bara bokstäver, siffror, `_` och `-`. En position är 0–360 000 sekunder.
- **Fel:** `401 login` utan inloggning, `405 method` för andra metoder, `415 type` om kroppen inte är `application/json`, `422 invalid` för felaktiga ändringar och `500 save` om servern inte får skriva.
- **Bara JSON.** Ett formulär på en annan webbplats kan inte skicka `application/json` utan att webbläsaren först frågar servern (CORS preflight), och API:t godkänner inga sådana frågor. Det skyddar mot förfalskade anrop.
- **Appen** (`app/src/storage.js`) visar först kopian i `localStorage` och hämtar sedan kontots data. Positionen skickas högst var femtonde sekund under uppspelningen, men direkt vid paus, när videon tar slut och när sidan lämnas (`fetch` med `keepalive`). Sparade föreläsningar och prenumerationer skickas direkt. Svarar servern inte, eller utan inloggning (`401`), väntar ändringarna i webbläsaren och skickas nästa gång servern svarar. När fliken visas igen hämtas det som kan ha ändrats på en annan enhet.
- **Lokalt**, på PHP:s utvecklingsserver utan inloggning, hör datan till användaren `local`.

Referensimplementationen sparar varje användares data i `api/data/users/<användarnamn>.json`, med samma lås som listorna. Mappen skyddas av `api/data/.htaccess`. På cgi.arcada.fi behöver PHP skrivrätt i mappen (se README). Den riktiga backenden kan spara datan i en databas.

## Krav på den riktiga backenden

Referensimplementationen visar flödet men lämnar följande till den riktiga backenden:

1. **Behörighet.** Bara lärare får ladda upp. Rollen måste kontrolleras på servern vid varje anrop, eftersom en kontroll i webbläsaren går att kringgå. Referensimplementationen jämför den inloggade användaren med en fast lärarlista (se `me.php` ovan). Den riktiga backenden kan i stället läsa rollen från en katalogtjänst.
2. **Utkast bara till lärare.** Lärarens vyer (Studio och videosidan i lärarrollen) hämtar `courses.php?utkast=1` och `course.php?id=…&utkast=1`. Servern ska bara ta med utkast när användaren är lärare. Utan parametern, eller för en student, skickas bara publicerade och kommande föreläsningar. Referensimplementationen använder samma regel som för uppladdningen.
3. **Filtyp efter innehåll.** Kontrollera filens första byte (MP4: `ftyp` på position 4, WebM: `1A 45 DF A3`), inte bara filändelsen.
4. **Säkra filnamn.** Spara under ett slumpat namn med fast filändelse, så att en uppladdad fil aldrig kan köras som kod. Ofullständiga uppladdningar ska ligga utanför den publika webbroten eller i en mapp som inte går att hämta från (`api/data/.htaccess`).
5. **Lås.** Lås den temporära filen medan en bit skrivs, och lås listan över föreläsningar medan den uppdateras.
6. **Städning.** Ta bort ofullständiga uppladdningar som inte har fått någon ny bit på ett dygn.
7. **Utrymme och storlek.** Kontrollera ledigt utrymme innan uppladdningen startar och ha en övre gräns per fil (8 GB i referensen).
8. **Uppspelning.** Videorna måste levereras med stöd för HTTP Range (`206 Partial Content`), annars går det inte att spola. Apache gör det som standard.
9. **Miniatyren.** Lita inte på data-URL:ens typ. Kontrollera att innehållet är en JPEG och begränsa storleken, och spara bilden under ett slumpat namn som videon.
10. **Nya kurser.** Bara lärare får skapa kurser, med samma kontroll på servern som för uppladdningen. Lås listan över kurser medan den uppdateras, och kontrollera att kurskoden är unik.
11. **Ändra och ta bort.** Samma kontroll av rollen vid varje anrop. När en föreläsning eller kurs tas bort ska videorna och miniatyrerna också tas bort, och bara filer i mappen för uppladdningar får raderas (referensen använder `basename()`).
12. **Användarens data.** Tittarhistoriken är personuppgifter. Den ska bara gå att läsa och ändra för användaren själv, och den ska gå att ta bort (`DELETE userdata.php`). Andra användares PHP-skript ska inte kunna läsa den, vilket är en risk när alla skript körs som `www-data`.

Läs av serverns gränser och skrivrätter med `tools/serverkoll.php` innan uppladdningen tas i drift. På Arcada körs PHP på cgi.arcada.fi; people.arcada.fi spärrar alla PHP-filer. På cgi.arcada.fi körs PHP som `www-data`, som bara får läsa i användarens mapp. Hur skrivrätten ges står i README.

## Rekommendation till lärarna

Filen sparas precis som den laddas upp och kodas inte om. Både bilden och ljudet måste därför redan vara i format som webbläsare kan spela: H.264 med AAC-ljud i MP4, eller VP9/AV1 med Opus-ljud i WebM. Ljud i till exempel AC-3 spelas inte upp i alla webbläsare, och då är videon tyst fast bilden syns.

Uppladdningen klarar stora filer, men mindre filer går snabbare och tar mindre plats. Föreläsningar med bilder och tal blir bra i 720p med H.264 på 1–1,5 Mbit/s, vilket ger ungefär 1 GB för två timmar. I HandBrake: förinställningen *Fast 720p30* och rutan *Web Optimized* ikryssad. Rutan lägger filens index först, så att uppspelningen kan börja innan hela filen är hämtad.

## Testa

```bash
php -S localhost:8000 router.php     # i projektroten
node tools/test-uppladdning.mjs      # i ett annat fönster
```

Testet laddar upp en demovideo i bitar på 256 kB. Det pausar mitt i och fortsätter, kontrollerar att videon går att spela upp och prövar felfallen ovan, också att miniatyren sparas och att en falsk miniatyr avvisas. Allt som testet laddar upp tas bort efteråt. Att skapa kurser testas med `tools/test-gransnitt-kurs.mjs`, som också kräver Vite (se README).

För att tömma uppladdningarna för hand: ta bort `api/data/uploads.json` och filerna i `uploads/` utom `.htaccess`. Kurser som har skapats tas bort med `api/data/courses.json`.

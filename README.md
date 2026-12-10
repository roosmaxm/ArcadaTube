# ArcadaTube

En frontend för föreläsningsvideor, byggd i React med ett litet PHP-API. Examensarbete (lärdomsprov) i informationsteknik vid Arcada.

**Författare:** Max Roos · **Handledare:** Dennis Biström

Sidan: <https://cgi.arcada.fi/~roosmaxm/ArcadaTube/> (kräver Arcadas inloggning)

## Vad appen gör

- **Studerande** bläddrar bland kurser och prenumererar på dem. Prenumererade kurser syns under *My courses* i sidomenyn. De ser föreläsningarna i en egen videospelare med kapitel och kan söka. Historik och sparade föreläsningar har egna sidor, och en video fortsätter där den slutade.
- **Lärare** laddar upp föreläsningar, skapar kurser och redigerar eller tar bort det de har lagt till, från *Studio*. Uppladdningen sker i bitar och fortsätter efter ett avbrott.
- **Rollen** kommer från Arcadas inloggning. Användarnamnen i listan `TEACHERS` i `api/lib.php` är lärare, och alla andra är studerande.
- **Kontot:** historiken, positionen i varje video, sparade föreläsningar och prenumerationer sparas på servern och följer med mellan datorer och telefoner.
- Ljust och mörkt tema, mobilanpassad layout och kortkommandon i spelaren.

## Teknik

- React 19, React Router 7 och Vite 6
- PHP 8. API:t svarar med JSON och sparar data i JSON-filer i `api/data/` (ingen databas).
- Tester med puppeteer-core i Chrome, tillgänglighetsgranskning med axe-core och mätningar med Lighthouse och web-vitals

## Mappar

```
api/              PHP-API:t
  courses.php       alla kurser med spellistor, POST skapar en kurs
  course.php        en kurs, PUT ändrar och DELETE tar bort den
  lecture.php       PUT ändrar och DELETE tar bort en uppladdad föreläsning
  upload.php        uppladdning av videor i bitar
  me.php            vem som är inloggad och om användaren är lärare
  userdata.php      kontots historik, positioner, sparade och prenumerationer
  lib.php           gemensamma funktioner och lärarlistan
  data/             filerna här skapar API:t när sidan används
app/              React-appen (källkoden)
  src/pages/        sidorna
  src/components/   sidhuvud, sidomeny, videokort, videospelaren m.m.
  src/player/       videoelementet som extern källa för React
  src/storage.js    kontots data, synkas med api/userdata.php
  src/upload.js     uppladdning i bitar
docs/             uppladdning.md: kontraktet för uppladdningen mellan frontend och backend
testdata/         kurser och demovideor för testerna och lokal körning (bara lokalt)
tools/            gränssnittstester, mätningar och deras resultat (tools/resultat/)
uploads/          uppladdade videor, .htaccess hindrar att skript körs här
index.html        skickar vidare till dist/
router.php        låter PHP:s utvecklingsserver spola i videor (Range-anrop)
```

## Köra lokalt

Kräver PHP 8 och Node.js 20. Starta PHP-servern i repots rot och Vite i ett annat fönster:

```bash
php -S localhost:8000 router.php

cd app
npm install
npm run dev
```

Öppna <http://localhost:5173>. Vite skickar anropen till `/api` vidare till PHP-servern.

- Testdatan i `testdata/` ger fyra kurser med 17 föreläsningar och demovideor. Utan mappen är sidan tom tills en lärare lägger till något.
- Lokalt räknas alla som lärare. Studentvyn får man genom att starta PHP med `ARCADATUBE_ROLL=student php -S localhost:8000 router.php` (i PowerShell först `$env:ARCADATUBE_ROLL = "student"`).
- Den byggda versionen: `npm run build` i `app/` skapar `dist/`, som PHP-servern visar på <http://localhost:8000/dist/>.

## Tester och mätningar

Testerna kräver Google Chrome och att PHP-servern och `npm run dev` är igång:

```bash
cd tools
npm install
cd ..
node tools/test-gransnitt.mjs
```

De övriga testerna heter `tools/test-*.mjs`, och varje test och mätning har också ett npm-skript i `tools/package.json`. Mätningarna (`matning-*.mjs`) och tillgänglighetsgranskningen (`granskning-axe.mjs`) körs mot den byggda appen. I början av varje fil står hur den körs. Resultaten från rapporten ligger i `tools/resultat/`.

## Publicera på servern

På cgi.arcada.fi ligger appen i `~/html/ArcadaTube`.

1. Kör `npm run build` i `app/`.
2. Ladda upp `index.html`, `dist/`, `api/` och `uploads/.htaccess`. `testdata/` ska inte upp.
3. Ge PHP skrivrätt via SSH (`ssh <användarnamn>@penti.arcada.fi`) i appens mapp:

```bash
mkdir -p uploads api/data/tmp api/data/users
[ -f api/data/uploads.json ] || echo '[]' > api/data/uploads.json
[ -f api/data/courses.json ] || echo '[]' > api/data/courses.json
chmod o+wxt uploads api/data/tmp api/data/users
chmod o+w api/data/uploads.json api/data/courses.json
```

`api/data/.htaccess` hindrar att datafilerna hämtas direkt. `app/`, `tools/`, `docs/` och `router.php` behövs inte på servern.

## Begränsningar

- JSON-filerna räcker för en demo. En tjänst i drift skulle behöva en databas.
- `api/upload.php` är en referensimplementation. Kraven på en riktig backend står i `docs/uppladdning.md`.
- På cgi.arcada.fi körs alla användares PHP som samma användare (`www-data`), så också andras skript kan skriva i de skrivbara mapparna. Därför är bara de mappar och filer som listas ovan skrivbara.

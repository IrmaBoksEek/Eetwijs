# Eetwijs 3.0 – Supabase + GitHub Pages

Een Nederlandse eetplanner voor Irma en Tijmen. Deze versie gebruikt echte accounts met Supabase Auth en PostgreSQL in plaats van de lokale profielwissel. GitHub bewaart en publiceert alleen de broncode, niet de eetgegevens.

## Wat je krijgt
- Concrete producten en recepten met een basis plus afzonderlijke ingrediënten. Elk ingrediënt heeft eigen smaakvoorkeuren; de keuzehulp houdt rekening met de ingrediënten van de combinatie. Historische algemene voorbeelden blijven bewaard onder Oude voorbeelden, maar worden niet voorgesteld.
- Aparte smaaklijsten in de eetbibliotheek: voeg ingrediënten toe bij Niet mijn smaak, of markeer een gerecht met dezelfde knop. Persoonlijke suggesties filteren de eigen voorkeur, gezamenlijke suggesties beide. Herkenning gebruikt de naam, ingevulde ingrediënten en eventuele alternatieve namen; handmatig plannen en registreren blijven mogelijk.
- Registratie met eigen e-mailadres/wachtwoord, inloggen, uitloggen, wachtwoordherstel.
- Eenmalige uitnodigingscode (48 uur) om het tweede account te koppelen; ieder ziet zijn eigen profiel.
- Gedeelde eetbibliotheek, persoonlijke smaakvoorkeuren, gezamenlijk avondeten met varianten en een gedeelde boodschappenlijst.
- Eigen eetregistratie, persoonlijke plannen en persoonlijke notities.
- Optioneel per eetmoment delen (naam, datum, eetmoment en tijd; geen notities/gevoel); los opt-in voor samenvattende inzichten.
- Automatische opslag en verversing ongeveer elke 12 seconden. Gelijktijdige wijzigingen worden niet overschreven: bij conflict eerst de onopgeslagen back-up exporteren en de databaseversie vernieuwen. De app werkt online; bij internetverlies blijven wijzigingen in het open tabblad staan totdat opslag lukt of je ze exporteert.
- Import van Eetwijs 1.0/2.0-back-ups, per eigen account; bestaande clouditems gaan voor, gedeelde onderdelen worden samengevoegd en de andere persoon's persoonlijke gegevens worden niet geïmporteerd. Eigen geïmporteerde registraties blijven standaard ongedeeld.

## Installatie: 1. Supabase

Het Eetwijs-project is al ingericht; de migratie is toegepast. Herhaal deze eerste installatie alleen bij een nieuw leeg project.
1. Maak een **nieuw, leeg** Supabase-project voor Eetwijs, dus niet in de database van Thuisbasis. Kies een regio passend bij jullie wensen.
2. Open **SQL Editor**, plak de inhoud van `supabase/migrations/001_eetwijs.sql` en voer deze één keer uit.
3. Controleer in **Authentication** dat e-mail/wachtwoordregistratie is toegestaan en e-mailbevestiging aanstaat. Stel desgewenst eigen SMTP in als e-mailbezorging dit vereist.
4. Kopieer onder **Connect / API Keys** de project-URL en de **publishable** key (of oude anon key). Gebruik nooit een databasewachtwoord, secret key of service-role key in GitHub of de frontend.

## Installatie: 2. GitHub
1. Maak een nieuw, bij voorkeur privé, GitHub-project `Eetwijs`. Pak het ZIP-bestand uit en plaats **alle** bestanden uit de hoofdmap in de root van de repository, ook de verborgen map `.github`.
2. De repository heeft al een `config.json` met uitsluitend de browser-publieke project-URL en publishable key. Optioneel kun je onder **Settings > Secrets and variables > Actions > Variables** de waarden overschrijven:
   - `SUPABASE_URL`: https://<project-ref>.supabase.co
   - `SUPABASE_PUBLISHABLE_KEY`: de publishable key (of oude anon key). Beide waarden mogen naar de browser. Gebruik geen service-role key of andere geheimen.
3. Onder **Settings > Pages > Build and deployment > Source** kies **GitHub Actions**. GitHub Pages voor een privé-repository vereist een geschikt betaald GitHub-abonnement. Maak de repository niet openbaar zonder bewuste keuze. Ook bij een openbare inlogpagina blijven de appgegevens achter Supabase Auth; plaats geen persoonlijke input in de repository.
4. Ga naar **Actions > Eetwijs checks and Pages > Run workflow** op de default branch. De testjob draait bij pushes; na geslaagde tests wordt op de default branch ook automatisch gepubliceerd. Een handmatige workflow-run blijft mogelijk. Onder Settings > Pages verschijnt na deployment de URL.
5. Voeg in Supabase bij **Authentication > URL Configuration** de precieze GitHub Pages-URL toe als **Site URL** en toegestane redirect URL, inclusief het basispad. Dit is essentieel voor e-mailbevestiging en wachtwoordherstel.

## Eerste gebruik
1. Open de GitHub Pages-URL. Irma registreert met haar eigen e-mailadres en bevestigt dit via de mail.
2. Na inloggen maakt Irma een huishouding aan en kiest 'Irma'. Onder Instellingen > Huishouding staat de uitnodigingscode.
3. Tijmen registreert met zijn eigen e-mailadres, bevestigt dit, logt in en kiest 'Huishouding koppelen' met die code. Hij krijgt automatisch het andere profiel.
4. Test gezamenlijke planning en favorieten. Controleer dat een niet-gedeelde registratie niet in het andere account verschijnt. Test delen en de toestemming weer intrekken.
5. Optioneel: importeer in ieder account een bestaande lokale back-up via Instellingen. Let op: een Eetwijs 1.0-back-up wordt aan Irma toegewezen. Deel geen bestand met private gegevens met iemand anders tenzij dat de bedoeling is.

## Ontwikkeling en controle
```sh
npm ci
npm test
SUPABASE_URL=https://<project-ref>.supabase.co SUPABASE_PUBLISHABLE_KEY=<publishable-key> npm run build
```
Serveer vervolgens de map `public/` met een gewone lokale developmentserver en voeg de lokale URL zo nodig toe aan de Auth redirect allowlist. Gebruik HTTPS bij echte publicatie.

Automatische tests:
- `tests/database.test.mjs`: voert de echte Postgres-migratie uit in PGlite met nagebootste Supabase auth.uid() en rollen. Test leden en buitenstaander, verbod op anonieme RPC en directe tabeltoegang, éénmalige uitnodiging, private projecties, toestemming intrekken en revisieconflict.
- `tests/model.test.mjs`: gegevensscheiding, gedeelde projecties, back-up en import, behoud van ieders voorkeuren.

De SQL is lokaal getest en toegepast op het Eetwijs-project; de GitHub Actions-build en eerste deployment zijn geslaagd. Auth-mail en gebruik met beide echte accounts moeten nog in de praktijk worden getest. Geen echte data of accountwachtwoorden zijn meegeleverd.

## Veiligheidsmodel
Geen profielwissel in de cloudversie. De database identificeert de gebruiker aan de hand van auth.uid(), niet de door de browser opgegeven naam. De database bevat een eigen niet-openbaar schema met RLS en zonder directe tabeltoegang; uitsluitend expliciet geautoriseerde RPC-functies kunnen gegevens lezen en schrijven. Uitnodigingen zijn eenmalig. De SQL projecteert alleen individueel gekozen velden van een andere gebruiker. Persoonlijke notities gaan niet mee in de gedeelde bibliotheek of projecties. Gelijktijdige updates worden transactioneel beschermd met een gezamenlijke revisie. De browser toont hooguit de eigen private en toegestane gedeelde gegevens; het auth-token wordt door de SDK beheerd. Log uit op een gedeeld apparaat. De eerste versie gebruikt per lid en huishouding JSON-documenten (max. 3 MB per document) voor eenvoudig beheer; bij grotere datasets kan later een genormaliseerde migratie volgen.

Documentatie:
- https://supabase.com/docs/reference/javascript/auth-signup
- https://supabase.com/docs/guides/database/functions
- https://supabase.com/docs/guides/getting-started/api-keys
- https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages

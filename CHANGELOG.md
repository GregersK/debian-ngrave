# Changelog

## v6.2 (Juni 2026)

Skrifttyper med ægte ÆØÅ + hurtigere gravering + skilt-sikkerhed + menu-opdeling + robust auto-opdatering + port 80 som standard + beta-kanal + opdaterings-overvågning + template-backup.

### Nyt GUI (mobil først)
- Helt nyt designsystem (`static/ngrave.css`) med lyst/mørkt tema, samme layout på iPhone og desktop: tabeller bliver til kort på små skærme, store trykflader, 16 px inputs (ingen iOS-zoom ved fokus).
- **Toasts i stedet for `alert()`**, modal-dialoger, statuslinje med levende køtal for nøgler og skilte (klik for at hoppe til køen).
- **Hash-navigation** (`#skilte`, `#koe-noegler` …): browserens tilbage-knap og bogmærker virker, og en genindlæsning bliver på samme side.
- **Nyt skilt**: live forhåndsvisning (se nedenfor), skrifttype-galleri der viser de rigtige streger (ikke webfonts), linje-for-linje redigering med pile, størrelse/justering pr. linje, kladde gemmes lokalt så en genindlæsning ikke mister indtastningen.
- **Nøgle-job**: pladen vises som et skematisk gitter med nummererede slots, aktuelt start-slot fremhævet og en klar fejl hvis start-slot ligger uden for pladen (Send-knappen deaktiveres).
- **Kø**: "Lav igen" på fejlede/færdige skilte og hele batches (`POST /api/skilte/<id>/gentag`, `/api/batches/<id>/gentag`), læsbare fejlårsager i stedet for rå undtagelser, auto-opdatering kun når fanen er synlig.
- Skilt-templates har nu felter for **feed, feed Z, rpm, Z-dybde og prox-offset** i UI'et (backend understøttede det siden v6.0, men der var ingen måde at sætte dem på) og kan knyttes til en maskine.

### Opdatér fra GUI'en
- **System → Søg efter opdatering → Opdater nu.** Viser den nye version og hvad der er nyt, og installerer den uden SSH. Virker også på servere der er opdateret automatisk fra v6.1.1, uden at `install.sh` køres igen.
- **Sikkerhedsnet** (gælder også den natlige `opdater.sh`): databasen kopieres først til `backup/` (5 nyeste), den nye version prøves af på en kopi af databasen, og kan den ikke starte, sættes den gamle tilbage. Køen er på pause imens, og der opdateres ikke, mens der sendes til en maskine.

### Statistik — og oprydning sletter ikke længere
- **"Ryd færdige" sletter ikke længere jobs.** De skjules i køen (ny kolonne `ryddet`) og bliver liggende i databasen. Det samme gælder, når et enkelt færdigt eller fejlet job fjernes. Ventende jobs, der annulleres, slettes stadig, for de er aldrig graveret.
- **System → Statistik**: antal nøgler, nøgle-jobs og skilte i alt og pr. dag/måned/år, maskine og template, med datofilter og CSV til Excel. Kun jobs der er sendt til maskinen tæller med (ikke fejlede, ikke testserverens tørkørsler).
- Jobs der blev ryddet op **før** denne version, er slettet og kan ikke genskabes. Siden viser i stedet, hvor mange nøgler, jobs og skilte der er *oprettet* siden databasens start.

### Testserver ved siden af produktionen (TESTSERVER.md)
- `NGRAVE_TESTSERVER=1`: intet sendes til maskinerne — hvert program gemmes som fil (System → *Testserver: gemte programmer*); maskiner kontaktes ikke (ingen online-tjek, ingen test-position); orange banner; ingen auto-opdatering. `NGRAVE_TEST_SEND_TIL=3` lader én maskine få rigtige jobs. `NGRAVE_SERVERNAVN` vises i fanen og øverst.
- `tools/kopier-fra-server.sh`: kopierer databasen fra en kørende server via SSH (SQLite backup — den gamle server ændres ikke) eller fra en fil (`--fil`), opgraderer kopien og sætter ventende jobs ud af spil (`tools/neutraliser_kopi.py`). Nægter at køre på en server uden testserver-flaget.
- `tools/sammenlign_v611.py`: bygger hvert gemt nøgle-program igen med den rigtige v6.1.1-kode (fra git-tagget) og viser IDENTISK — eller ÆNDRET med årsagen (materiale, optimering, Block-lås slået fra …).
- `install.sh`: `NGRAVE_REF` (branch/tag), testserver-indstillinger, og installerer nu `sudo` (sudoers-reglen var der, men pakken manglede — så auto-opdateringen kunne ikke genstarte tjenesten).
- Maskinlisten scroller vandret i stedet for at gøre hele siden bredere; langt servernavn og status-tekster ombrydes på telefon.

### Sikker udrulning fra v6.1.x (fundet ved gennemgang før udrulning)
- **Templates der havde valgt en anden skrifttype end Block, ville have skiftet udseende.** v6.1.x graverede ALT i Block (skrifttyperne virkede ikke — se nedenfor), så en template med fx Roman ville pludselig gravere i Roman med en anden bredde. Ved opdateringen markeres sådanne templates *Gravér alt i Block (som i v6.1)*; de graverer byte-identisk med v6.1.1, indtil fluebenet fjernes i templaten. Verificeret mod den rigtige v6.1.1-kode.
- **Eksisterende maskiner får optimering *Ingen*** (før: *Fuld*), så intet program ændrer sig ved opdateringen. Nye maskiner får *Fuld*.
- **Halv-opdateret server**: hvis tjenesten ikke genstartes efter opdateringen, gik den gamle side i stykker (de nye JS-filer kræver ny kode) og hvert nøglejob fejlede (ny gcode_worker mod gammel font_manager i hukommelsen). Nu: de gamle filnavne leverer uændret v6.1.1-JS med et banner om genstart, den nye side bruger nye filnavne og advarer hvis serveren er gammel, og `workers/_samme_version.py` genindlæser forældede moduler. Testet: ordren gav byte-identisk v6.1.1-program.
- **v6.1.1-servere ville slet ikke have fået v6.2.** `install.sh` gør `ngrave-update.sh` kørbar, hvilket git regner for en lokal ændring, og derfor blev skiftet til en version med et ændret script afvist. `ngrave-update.sh` er nu identisk med v6.1.1 (låst af en test), og den nye logik ligger i `opdater.sh`, som `install.sh` sætter timeren til at bruge. En v6.1.1-server får altså v6.2 med sit gamle script; beta-kanal, overvågning og sikker genstart kræver at `install.sh` køres igen.
- **Ingen nedgradering**: en server installeret fra en branch, der er nyere end det nyeste tag, bliver ikke sat tilbage til tagget.
- **`opdater.sh` kan genstarte som root uden `sudo`** (før blev genstarten stille sprunget over på servere uden sudo).
- **Frigiv** virker kun på plader der står *på hold* (et klik fra en forældet fane kunne sætte en færdig plade i kø igen → dobbelt gravering). **Annuller** afvises mens et program sendes.
- **Nedlukning**: venter på igangværende sendinger, og jobs der ikke nåede at blive sendt, går tilbage i køen (før: *fejl* — og et tryk på *prøv igen* efter en afbrudt, men faktisk gennemført sending kunne give dobbelt gravering).
- **Skrifttype der ikke kan indlæses** (fx manglende Python-pakke efter en fejlet `pip install`) gav stille Block i stedet — en hel plade i forkert skrift. Nu fejler jobbet med en tydelig besked, og preview/galleri siger det samme.
- **Lavt løft**: minimum 1,5 mm gælder nu efter maskinens Z-offset (et negativt offset kunne give under 1,5 mm).
- **Validering**: kalibrering og nøgle-templates afviser tekst i tal-felter (blev før gemt og fik graveringen til at fejle). Grid-værdier escapes i HTML.

### Nøgler: materialer, lavt løft mellem bogstaver, fræserens bredde
- **Materialer** (Nøgler → Materialer): hastighed (feed XY/Z), spindel-rpm, Z-løft, prox/dybde og fræser samlet i en profil — fx *Messing* og *Akryl/plast*. En nøgle-template peger på ét materiale; retter man materialet, gælder det alle templates der bruger det. Templates uden materiale bruger deres egne værdier præcis som før.
  - Ved opdateringen oprettes profilen **Messing** ud fra de værdier templates oftest bruger på den installation. Ingen templates kobles på automatisk.
  - Et materiale der bruges af templates kan ikke slettes. Eksport/import tager materialerne med (matches på navn).
- **Lavt løft mellem bogstaver** (pr. materiale eller template): fræseren løftes fx kun 2 mm mellem stregerne på samme nøgle, og fuldt Z-løft bruges stadig efter nøglens sidste streg (før kørsel til næste nøgle). Mindst 1,5 mm — nøglehovedets ramme kan være 0,8–1,0 mm høj — og aldrig over Z-løftet. Tomt = som før. Gælder G-code-maskiner (S5). Anslået ca. 12 % kortere tid pr. nøgle med standard-templaten ved 2 mm (groft regnestykke — ikke målt på maskinen).
- **Fræserens stregbredde i forhåndsvisningen**: stregerne tegnes så brede som fræseren skærer, så man ser om små bogstaver flyder sammen. Advarsel når teksthøjden er under ca. 7 × stregbredden.

### Skrifttyper: ægte ÆØÅ overalt, flere fonte, bogstavafstand, hurtigere gravering
- **Ægte Æ Ø Å æ ø å i alle skrifttyper.** Hershey-fontene har dem ikke; de bygges nu af fontens egne bogstaver (`workers/dansk.py`): Ø = O + skråstreg, Å = A + ring (dobbelt/tredobbelt i fede fonte), Æ = A'ets venstre halvdel + E med stammen i spidsen, æ = a + e. Egen opskrift for opret, kursiv (hældningen rettes ud først), script og gotisk. Et konstrueret bogstav er aldrig bredere end den gamle erstatning (AE/OE/AA), så intet der passede før, kommer til at stikke ud.
  - Skilte: altid ægte ÆØÅ.
  - Nøgle-templates: nyt valg **Ægte Æ Ø Å** — slået til på nye templates, slået *fra* på eksisterende (de graverer præcis som før), kan slås til pr. template.
- **10 nye skrifttyper** (SIL Open Font License, filer + licens i `fonts/`): **Relief SingleLine** (moderne sans tegnet til CNC, med kerning) og EMS Readability (+ kursiv), Nixish (+ kursiv), Osmotron, Tech, Allure, Felix og Elfin — alle med ÆØÅ.
- **Menuen ryddet op**: 5 af de 18 skrifttyper var streg for streg de samme som en anden (Sans simpel = Roman simpel, Sans fed = Roman, Times fed = Roman fed, Gotisk = Blackletter tysk, Gotisk fed = Blackletter engelsk). Dubletterne er skjult i menuerne, men virker uændret i templates der bruger dem (og vises som "(ældre)" når sådan en template redigeres, så en gem ikke skifter fonten). Menuerne er grupperet: Blok, Sans, Serif, Håndskrift, Gotisk. I alt 23 skrifttyper.
- **Bogstavafstand** i alle skrifttyper: pr. linje på skilte (stepper ved siden af højden) og pr. felt på nøgle-templates. Nøgle-templates havde kolonnerne i databasen, men de blev aldrig gemt og kunne ikke sættes i GUI'en.
- **Hurtigere gravering — færre penneløft** (`workers/optimering.py`), valg pr. maskine: *Fuld* (standard for nye maskiner; eksisterende står på *Ingen*) kæder streger der rører hinanden sammen — også baglæns — og tager den nærmeste næste; *Let* holder fontens rækkefølge og retning; *Ingen* er præcis som før. Samme streger graveres i alle tilfælde. Målt: 20–50 % færre løft i fede/gotiske fonte (fx Sans fed 236 → 119), ca. 20 % i enkle fonte, ~0 i Block. Forhåndsvisninger og font-galleriet viser penneløft og fræsevej; galleriet markerer de hurtigste fonte.
- **Block-fonten** kan nu `, : ; + # & ( ) ' ! ? * = _ @ %` (blev før sprunget stille over). Der var i forvejen afsat præcis den plads til dem, så intet andet på en nøgle flytter sig.
- **Nøgle-templates: forhåndsvisning med de rigtige streger** (`POST /api/templates/preview`) i stedet for browser-fonte og en gættet bredde. Man kan skrive sine længste tekster og se om de passer; rød besked hvis et felt stikker ud af zonen, gul hvis det ligger uden for zonens højde. Felt-fanen er nu brugbar på telefon.
- **Ordre-tjek før oprettelse** (`POST /api/batches/tjek`): stikker en tekst (eller det bredeste løbenummer) ud over nøglens zone, eller mangler et tegn i fonten, bliver man spurgt før ordren lægges i køen. Før blev teksten bare graveret ind over nabonøglen.
- Kurver i SVG-fontene flades ud med en tolerance der følger teksthøjden (glat på store skilte, ingen tusindvis af mikro-linjer på små), og alle fonte varmes op i baggrunden ved opstart.

### Kø: én tråd pr. maskine + sikre genforsøg
- **En slukket eller hængende maskine blokerer ikke længere de andre.** Køen var én serie: ét job ad gangen på tværs af alle maskiner, så fx en slukket maskine med mange jobs ventede 15–30 s pr. job før de næste maskiners jobs kom til. Nu har hver maskine sin egen arbejdstråd (stadig ét job ad gangen pr. maskine, ældste først).
- **Forbindelsesfejl prøves igen automatisk** (3 forsøg, pause 5 og 20 s), fordi intet er sendt når forbindelsen ikke kan oprettes. Fejl *midt i* en sending prøves aldrig igen automatisk (kunne give dobbelt gravering) — jobbet får Fejl med en forklaring, og »Gentag« beder fortsat om bekræftelse.
- **Fail-fast:** er en maskine opgivet, fejler dens øvrige ventende jobs straks (30 s) i stedet for at bruge 25 s hver.
- Nyt `fejl_kode` på nøgle- og skilte-jobs (additiv migration) og ny knap **»Prøv N jobs igen (maskinen kunne ikke nås)«**: `POST /api/jobkoe/gentag-fejlede`. Kun jobs hvor intet blev sendt sættes tilbage — så der er ingen risiko for dobbelt gravering, og der spørges ikke om bekræftelse.
- Forbindelses-timeout er nu 5 s (tidligere 15 s for S5 / 30 s for S3 før man fandt ud af at maskinen var slukket); timeout for selve dataoverførslen er uændret.
- Fejlteksterne skelner nu mellem »kan ikke nå maskinen« (tænd den, tjek netværk) og »forbindelsen røg midt i sendingen« (tjek maskinen før du gentager).
- **Skilte kan kun sendes til G-code-maskiner (S5).** Tidligere kunne et skilt sendes til en CIPHER (S3) maskine, som ikke forstår G-code. Afvises nu ved oprettelse, og kun S5-maskiner kan vælges i Nyt skilt.
- **Test-position** (Maskiner → Kalibrér) kører ikke samtidig med en sending, og kræver bekræftelse hvis der lige er sendt et program (maskinen graverer formentlig stadig). Fejlen ved slukket maskine er nu konkret i stedet for »Kunne ikke kontakte maskinen«.

### Online-kontrol af maskiner
- Ny kolonne **Forbindelse** under Maskiner (Online / Svarer ikke / Afviser forbindelsen), knappen **Tjek nu**, og en chip i statuslinjen: `⚠ 1 maskine svarer ikke`. Maskinvælgerne i Nyt job/Nyt skilt markerer maskiner der ikke svarer og advarer — men blokerer ikke (maskinen kan være tændt i mellemtiden, og køen prøver igen).
- Tjekket er kun `connect` + luk — der sendes aldrig data — og kører hvert 30. sekund (`NGRAVE_PROBE_INTERVAL`, `0` = fra). En maskine der lige har fået et program tjekkes **ikke** i 15 minutter (`NGRAVE_PROBE_EFTER_SEND`), og tjekket springes over mens nGrave selv sender. Status opdateres også af selve sendingerne.
- ⚠ Det er ikke afprøvet mod en rigtig gravemaskine under gravering. Test på én maskine først (se PR-beskrivelsen); `NGRAVE_PROBE_INTERVAL=0` slår baggrunds-tjekket fra uden at ændre andet.

### Skilte: ægte layout-motor + forhåndsvisning (WYSIWYG)
- Ny fælles `layout_skilt()` bruges af **både forhåndsvisning og gravering** — det du ser er det der graveres. Nyt endpoint `POST /api/skilt/preview` returnerer de faktiske streger.
- **Bounds-check rettet**: den første version af checken (kun i ikke-udgivne v6.2-commits) kontrollerede kun X-udstrækning og at *baseline* lå inden for skiltets højde — ikke de faktiske strøg. Tekst med nedhæng (g, j, p, q, y) eller en høj linje kunne derfor stadig række ud over over-/underkanten. Checken kigger nu på hele strøg-boksen i både X og Y og afviser med en konkret besked før jobbet lægges i køen.
- **Marginer og lodret placering er ændret** (vigtigt): tidligere var `margin_top` placeringen af første linjes *baseline* og en enkelt linje blev baseline-centreret — så teksten sad reelt ovenover midten og kunne rage op over kanten. Nu er margin *afstand fra skiltets kant til teksten*, en enkelt linje centreres lodret efter tegnhøjde, og flere linjer fordeles jævnt mellem øverste og nederste margin. **Skilte graveret med en tidligere version vil derfor ikke placeres identisk — lav en prøve i skrot inden produktion.**
- Skilte-API'et validerer nu input (tom tekst, størrelse, antal linjer, ukendt skrifttype) og afviser med 400 + forklaring i stedet for at lægge et job i køen der ender som `fejl`.

### Rettelser
- **Stored XSS i jobformularen**: navne på template-felter blev sat uescapet ind i `innerHTML` i `opdaterJobFelter`. Nu escapet.
- **Statuslinjen viste altid 0 kørende** (`status` talte ikke `running`-jobs). Rettet — chips viser nu "sender · N venter".
- **Skilt-template: maskine-tilknytning blev ikke gemt** ved opdatering af en eksisterende template (kun ved oprettelse). Rettet.
- Nøgle-ordrer: >5000 emner (tastefejl), manglende template og tekst i tal-felter giver nu en klar 400 i stedet for 500/halvt oprettede batches.
- Batches får en `fejl_besked`-kolonne (additiv migration — eksisterende databaser berøres ikke) så årsagen til en fejlet batch kan vises.

### Tests
- Ny testpakke (`python3 -m unittest discover -s tests`, 132 tests): layout-motoren (bounds inkl. nedhæng, centrering, margin, manuelt X, overlap-advarsel, preview og G-code bruger samme koordinater), skilte-API'et (validering, preview, gentag, feed/maskine i skilt-template), nøgle-ordrer (for store/ugyldige afvises med 400), statuslinje-tællere, eksport/import-roundtrip samt kø og online-kontrol (rigtige sockets mod en lokal falsk maskine: én tråd pr. maskine, genforsøg, fail-fast, probe-regler), skrifttyper (ÆØÅ i alle 28 fonte, bredde aldrig større end AE/OE/AA, bogstavafstand, kerning, skjulte dubletter) og sti-optimeringen (samme fræsevej, aldrig flere løft, ingen nye koordinater), materialer (validering, gravering med materialets værdier, sletning spærret, eksport/import) og lavt løft (fuldt løft én gang pr. nøgle, aldrig under 1,5 mm). **Kompatibilitets-test:** `tests/golden_v61.json` er fingeraftryk af G-code/CIPHER for 66 template/font-kombinationer lavet med koden FØR font-omskrivningen — eksisterende templates skal give byte-identisk output.

### Backup af templates (eksport/import)
- Ny **💾 Backup af templates**-sektion under **Maskiner**: eksportér alle nøgle- og skilt-templates til en JSON-fil, og importér dem igen (på samme eller en anden maskine).
- `GET /api/export` + `POST /api/import`. Import opretter nye templates (match på navn) og opdaterer eksisterende — **sletter aldrig noget**, sikker at køre flere gange.
- Kun de portable felter eksporteres (ikke `id`/maskine-tilknytning, som er lokale til hver installation).

### Opdaterings-overvågning (frossen flåde opdages nu)
- Update-scriptet skelner nu mellem **login-fejl** (udløbet/manglende token) og **rigtige netværksfejl** i loggen — i stedet for at kalde alt "netværk?", som tidligere skjulte et frosset repo i månedsvis.
- `GIT_TERMINAL_PROMPT=0`: git kan aldrig hænge på et login-prompt (systemd har ingen tty).
- Hver vellykket tjek skriver en **heartbeat**. `/api/systeminfo` + **Maskiner → System** advarer hvis maskinen ikke har tjekket ind i >48 timer (så en maskine der er holdt op med at opdatere ikke går ubemærket).

### Beta-/stable-kanal (staged rollout)
- En maskine kan nu vælge opdaterings-kanal i `/etc/ngrave/channel` (eller `/opt/ngrave/channel`): **`stable`** (standard) eller **`beta`**.
- **stable** henter kun endelige releases (`vX.Y[.Z]`). **beta** henter også pre-releases (`vX.Y-beta1`, `-rc1`, `-alpha`).
- Så man kan tagge fx `v6.3-beta1`, teste på 1-2 beta-maskiner, og først derefter tagge `v6.3` til hele flåden — uden "big bang". En beta-maskine rykker automatisk op til den endelige version når den udkommer.
- Aktivér beta på en maskine: `echo beta | sudo tee /etc/ngrave/channel`. Tilbage til stable: `echo stable | sudo tee /etc/ngrave/channel`.
- Kanalen + kørende version vises i **Maskiner → System**.

### Port 80 som standard
- Standard-porten er nu **80** igen (var midlertidigt 8080 i v6.1). Kan overskrives med `NGRAVE_PORT`.
- Hvis port 80 ikke kan bindes (fx en non-root proces uden `CAP_NET_BIND_SERVICE`, eller porten er optaget) falder servicen **automatisk tilbage til 8080** i stedet for at crashe — og starter en redirect fra 80 hvis muligt. Så maskinen kommer altid op, uanset opsætning.
- Kører man på en anden port end 80, 302-redirecter en lille server på port 80 til den rigtige port (uændret), så `http://ngrave.laas.local` uden port stadig virker.

### Robust auto-opdatering (service døde efter opdatering)
- Servicen kunne blive liggende nede efter en opdatering, indtil maskinen blev genstartet. Årsag: rammer systemd's start-rate-limit → `failed`-tilstand som først ryddes ved reboot.
- Update-scriptet kører nu `systemctl reset-failed` før genstart, verificerer at servicen faktisk kom op, prøver igen hvis ikke, og gemmer diagnostik (`systemctl status` + `journalctl`) i opdaterings-loggen ved fejl.
- Ny **System**-sektion under Maskiner viser kørende version + seneste opdaterings-log (`/api/systeminfo`) — så man kan se hvorfor en opdatering evt. fejlede, også fra mobil efter en reboot.
- Sudoers-reglen (nye installs) udvidet til også at tillade `start` og `reset-failed`.

### Menu opdelt i to produktioner
- Nøgler og skilte er to helt forskellige produktioner og har nu hver deres sektion i menuen: **🔑 Nøgler** (Nyt nøgle-job · Nøgle-kø · Nøgle-templates) og **🏷️ Skilte** (Nyt skilt · Skilte-kø · Skilt-templates), adskilt af skillelinjer, med **⚙ Maskiner** som fælles. Jobkøen kan nu åbnes direkte på den rigtige produktion.
- Menuen scroller vandret på mobil.

### Kritisk fejlrettelse: skrifttyper virkede ikke
- Alle ikke-block skrifttyper (Roman, Italic, Script, Gothic, Sans) faldt **stille tilbage til block-fonten** ved gravering. To fejl oven i hinanden i `font_manager.py`: forkert import (`hershey_fonts` i stedet for `HersheyFonts`) + kald til metoder der ikke findes (`load_font`/`get_glyph` i stedet for `load_default_font`/`glyphs_for_text`). SVG-preview'en brugte CSS-webfonts og så derfor korrekt ud, men maskinen skar block på alt.
- Rettet med korrekt import + API. Verificeret at alle skrifttyper nu renderer med rigtig orientering, højde og bredde.

### Flere skrifttyper
- Udvidet fra 13 (hvoraf 12 var i stykker) til 18 fungerende single-stroke skrifttyper — siden ryddet op og udvidet til 23 (se *Skrifttyper* øverst).
- Gamle font-nøgler i eksisterende templates/skilte (`romans`, `italict`, …) mappes automatisk til nærmeste rigtige skrifttype (bagudkompatibelt — ingen data mistes).
- Nøgle-template og skilt font-dropdowns udfyldes nu dynamisk fra font-listen.

### Dansk tegnsæt i skilte
- Hershey-skrifttyperne indeholder ikke ÆØÅ (de rendrede som blanke huller). Første løsning var AE/OE/AA; nu bygges ægte ÆØÅ (se *Skrifttyper* øverst).

### Skilt-sikkerhed (vigtigt før go-live)
- **Bounds-check** (første version — se rettelsen ovenfor): `skilt_worker` validerer nu at ALLE linjer passer inden for skiltets bredde/højde FØR spindlen tændes. Tekst der er for bred (eller manuel X/Y uden for kanten) afviser jobbet med en klar fejlbesked i stedet for at gravere ud over kanten ind i emne-holder/bord.
- Skilte-køen viser nu fejl-beskeden ved fejlede jobs, så operatøren kan se hvorfor.

## v6.1.1 (Juni 2026)

### Hotfix: port-80-redirector

v6.1 ændrede app.py's default-port fra 80 til 8080 (af hensyn til non-root install-modellen, hvor porte < 1024 kræver capability). Det brød eksisterende installs hvis systemd-unit ikke sender `NGRAVE_PORT` env-var — servicen kører fint, bare på 8080 i stedet for 80, og browsere fik `ERR_CONNECTION_FAILED` på den forventede URL.

- Tilføjet `_start_port80_redirector()` der starter en lille `http.server` på port 80 og 302-redirecter alle requests til `:NGRAVE_PORT`. Best-effort: hvis port 80 ikke kan bindes (ingen privilegier, allerede optaget), logges en INFO og servicen fortsætter uden redirector.
- Aktiveres automatisk når `PORT != 80`. Kan slås fra med `NGRAVE_REDIRECT_FROM_80=0`.
- Bevarer den forventede UX hvor brugere kan skrive `http://ngrave.laas.local` uden eksplicit port.

## v6.1 (Maj 2026)

Selv-review fixes oven på v6.0 — fundet ved kritisk gennemgang af v6.0-branchen før merge.

### Sikkerhed
- **Stored XSS i SVG-previews**: tre oversete sinks hvor bruger-strenge blev indsat råt i `innerHTML` — skilt-linjetekst, font-label og felt-navn. Alle wrappet i `esc()`. (v6.0's XSS-fix dækkede kun tabellerne, ikke SVG-renderene.)

### Kritisk regression
- **SIGTERM hængte service-shutdown**: v6.0's nye SIGTERM-handler satte kun `stop_event` uden at afslutte processen, hvilket undertrykte Pythons default-terminering. `systemctl stop ngrave` ville hænge i 90s indtil SIGKILL. Handleren rejser nu `SystemExit(0)` efter at have sat flaget.

### Robusthed
- **Skilt-template feed/rpm-feature virkede ikke**: `skilte_jobs` har ikke feed-kolonner, så worker'en faldt altid tilbage til konstanter selvom v6.0 påstod at templates kunne overskrive dem. `queue_worker` LEFT JOIN'er nu `skilt_templates`. Verificeret end-to-end at en template med rpm=12345 nu giver `M3 S12345` i G-koden.
- `PRAGMA busy_timeout=5000` + `connect(timeout=5)` på get_db og queue_worker → eliminerer spuriøs "database is locked" ved samtidig skrivning.

### Mindre
- `visNyTemplate` nulstiller nu `loebe_min_laengde`, `loebe_prefix_aktiv`, `loebe_suffix_aktiv` og felt-positioner — stale værdier fra sidst redigerede template hænger ikke længere ved i "Ny template"-formularen.
- `MACHINES.md` opdateret med note om at UI er den anbefalede metode (SQL er nu kun et alternativ til scripting/bulk-import).

## v6.0 (Maj 2026)

### Sikkerhed
- Servicen kører ikke længere som root. Ny system-bruger `ngrave` får `CAP_NET_BIND_SERVICE` så port 80 stadig virker.
- HTTP Basic Auth på alle `/api/*`-endpoints. Credentials autogenereres ved første install og lægges i `/etc/ngrave/ngrave.env`.
- Stored XSS i template-/maskine-navne mv. blokeret via central `esc()`-helper i UI.
- Auto-opdatering fra GitHub er nu **tag-baseret** og kører **dagligt** i stedet for hvert 5. minut fra `main`. Update-scriptet kører som `ngrave`-bruger; restart sker via en sudoers-regel der kun tillader `systemctl restart ngrave`.
- `apt upgrade -y` fjernet fra installer (uventet system-bred sideeffekt).

### Nyt
- **Maskine-CRUD i UI**: opret/rediger/slet maskiner direkte under fanen Maskiner. Manuel `sqlite3` ikke længere nødvendig.
- Test-position-knappen understøtter nu både G-code (S5) og CIPHER (S3) maskiner.
- Skilt-templates kan overskrive feed/feed_z/rpm/z_op_mm/prox_offset_mm i stedet for at bruge globale konstanter.
- DB-sti konfigurerbar via env var `NGRAVE_DB`.

### Robusthed
- SQLite kører nu i WAL-mode → ingen "database is locked"-fejl under last.
- Jobs der var `running` ved restart markeres `fejl` med begrundelse "Afbrudt ved restart" i stedet for at hænge for evigt.
- API'et returnerer korrekte HTTP-statuskoder (4xx/5xx ved fejl, ikke 200).
- Stack traces eksponeres ikke længere til klienter — logges server-side via `app.logger.exception`.
- `migrate_db()` skelner mellem "kolonne findes allerede" (tavst) og rigtige fejl (logges).
- `signal.SIGTERM`/`SIGINT` håndteret så queue worker kan stoppe pænt.

### Rettelser
- `schema.sql` havde en duplikeret `CREATE TABLE maskiner` — fjernet.
- `schema.sql` mangledes mange kolonner som kun blev tilføjet via migration. Fresh installs har nu alle kolonner i CREATE TABLE.
- `gcode_worker.byg_job()` og `cipher_worker.byg_job()` (forældet single-job-kode uden ekstra-felt-support) fjernet.
- Bare `except:` udskiftet med `except Exception:`.
- Lowercase `æ/ø/å` fjernet fra `block_font.CHAR_MAP` (uopnåelig kode efter `tekst.upper()`).

## v5.0 (April 2026)

### Nyt
- Dynamiske felter per nøgle-template (op til 4 med custom navne)
- Per-felt skrifttype og tekststørrelse
- X/Y placering per skilt-linje (manuel eller auto)
- Skilt-template: tilføj/fjern linjer + per-linje størrelse
- Font-visualisering i live preview (approximeret med web fonts)
- Kopi-funktion for nøgle-templates
- Ryd-op knap i jobkø
- Light/Dark mode med browser-hukommelse
- 13 skrifttyper via Hershey Fonts + custom Block font

### Rettelser
- Batch-gravering: hele plade sendes nu som ét G-code program
- Kalibrering: decimaler (f.eks. 3.5mm) gemmes korrekt
- Template gem: null-font fejl rettet
- JavaScript syntaksfejl (ubalancerede klammer) systematisk rettet

## v4.0 (April 2026)

### Nyt
- Maskin-kalibrering (X/Y/Z offset per maskine)
- Test-position knap (kører til 0,0 uden spindle)
- Start-slot valg ved job-oprettelse
- Skiltegravering med live visualisering
- Skilt-templates med margin/linje-afstand
- Ryd-op funktion for jobkø
- Farvetema huskes (light/dark)

## v3.0 (April 2026)

### Nyt
- Dynamisk job-form baseret på aktive template-felter
- On-hold batch workflow
- Auto-udfyld grid (start X/Y + afstand)
- Jobkø opdelt i Nøgle-jobs og Skilte-jobs
- Per-felt visualisering med SVG preview

## v2.0 (April 2026)

### Nyt
- Plader fjernet — grid direkte i templates
- Skilt-gravering (1-10 linjer, font, justering, højde)
- Automatisk DB-migration ved opstart
- Port 80 support

## v1.0 (April 2026)

### Initial release
- Flask-baseret gravesystem
- G-code generering til Vision Phoenix S5
- CIPHER CEF generering til Vision Phoenix S3
- Custom single-stroke block font med ÆØÅ
- Prox-sensor integration
- Batch-opdeling med on-hold workflow
- Web UI med dark mode

# Forms Solver

[English](README.md)

Rozszerzenie Chrome (MV3), które rozwiązuje pytania w Google Forms przy pomocy Claude.

- **Pole tekstowe / data / czas**: kliknięcie w pole wpisuje odpowiedź.
- **Radio / checkbox / lista / skala / siatka**: najechanie kursorem na poprawną opcję ją zaznacza (błędne są ignorowane, nic nie jest odznaczane).
- Wszystkie pytania są rozwiązywane w tle od razu po otwarciu formularza. Na stronie nie ma żadnego UI.
- Wskaźnik postępu: dopóki odpowiedzi są jeszcze przygotowywane, ikona rozszerzenia w tej karcie pokazuje bursztynową liczbę (ile zostało; po najechaniu pojawia się podpowiedź). Znika, gdy wszystkie odpowiedzi są gotowe, więc pole, które jeszcze nic nie robi, po prostu nie ma jeszcze odpowiedzi.
- Obrazki z pytań i opcji trafiają do modelu.
- Model sprawdza odpowiedzi w sieci. Jeśli czegoś nie wie, od razu szuka. Strony typu Brainly, ściągi i social media są zablokowane. Odpowiedź uznaje się za potwierdzoną, gdy wspiera ją 1 źródło autorytatywne albo 2 niezależne domeny (sprawdza to kod, nie tylko prompt).
- **Tryb szybki** (przełącznik w popupie): model odpowiada z własnej wiedzy, a szuka w sieci tylko wtedy, gdy nie jest pewny. Nie ma dodatkowej rundy weryfikacji. Typowe pytanie trwa ok. 2 s zamiast ok. 10 s, ale takie odpowiedzi są oznaczane jako niezweryfikowane.

## Etyczne użycie

Forms Solver służy do uczenia się, eksperymentowania i tworzenia z AI. To **nie** jest narzędzie do oszukiwania.

Proszę nie używać go do:

- rozwiązywania sprawdzianów, kartkówek, egzaminów ani żadnych ocenianych zadań, jeśli nauczyciel lub szkoła nie zezwolili na pomoc z zewnątrz albo na AI,
- oddawania odpowiedzi wygenerowanych przez AI jako własnej pracy, gdy zasady mówią, że praca ma być samodzielna,
- wypełniania formularzy lub ankiet za inne osoby ani formularzy, których nie wolno Ci udostępniać osobom trzecim.

Dobre sposoby użycia:

- ćwiczenie na własnych formularzach i próbnych testach: najpierw odpowiedz samodzielnie, potem porównaj z modelem i sprawdź, dlaczego odpowiedź się różni,
- sprawdzenie swojej pracy po tym, jak zrobisz ją samodzielnie,
- testowanie i rozwijanie rozszerzenia na własnych formularzach, np. testowym,
- sprawdzanie, jak AI radzi sobie z różnymi typami pytań i gdzie się myli. Myli się, więc każdą odpowiedź zweryfikuj, zanim jej zaufasz.

Zasady:

- Stosuj się do zasad swojej szkoły, nauczyciela i egzaminu dotyczących AI. Jeśli nie masz pewności, najpierw zapytaj nauczyciela.
- Ocena zdobyta nieuczciwie nie oznacza, że znasz materiał. Oszukiwanie szkodzi najbardziej Tobie.
- Za sposób użycia tego oprogramowania odpowiadasz Ty. Autorzy nie popierają użycia łamiącego zasady szkoły lub właściciela formularza. Oprogramowanie jest udostępnione w stanie „takim, jakie jest” (patrz [Licencja](#licencja)).

## Instalacja
Najprościej: pobierz `forms-solver-extension.zip` z [najnowszego wydania](https://github.com/ddxnl/claudiusz/releases/latest), rozpakuj do folderu i wczytaj ten folder jak niżej (bez budowania). Popup powie, gdy wyjdzie nowa wersja: rozpakuj nowy plik do tego samego folderu i przeładuj rozszerzenie.

Budowanie samemu (potrzebny Node.js i npm):
```
npm install
npm run osv     # sprawdza wszystkie paczki w osv.dev
npm run build   # src/ -> extension/
```
W Chrome otwórz `chrome://extensions`, włącz tryb dewelopera, kliknij „Załaduj rozpakowane” i wskaż folder `extension/` (albo rozpakowany folder z wydania). Potem w popupie rozszerzenia wybierz źródło odpowiedzi: wklej klucz Anthropic API („Klucz API”) albo użyj subskrypcji („Subskrypcja”, patrz niżej).

## Tryb „Subskrypcja” (bez klucza API)
Odpowiedzi mogą przychodzić z Twojej subskrypcji Claude zamiast z płatnego API. Rozszerzenie nie dotyka tokenów logowania: przez Chrome Native Messaging rozmawia z małym lokalnym pomocnikiem (`host/`), który uruchamia oficjalne `claude -p` na Twoim koncie. Wyszukiwanie i weryfikacja źródeł działają tak samo jak w trybie API.

1. Zainstaluj Claude Code i zaloguj się (uruchom `claude`, potem `/login`).
2. Wybierz „Subskrypcja” w popupie i wklej pokazaną komendę w terminal (`curl -fsSL https://raw.githubusercontent.com/ddxnl/claudiusz/main/scripts/install.sh | sh`; pobiera pomocnika do `~/.forms-solver`). Z klonu repo to samo robi `npm run install-host`. Skrypt rejestruje pomocnika we wszystkich wykrytych przeglądarkach Chromium (Chrome, Chromium, Helium, Brave, Edge; macOS i Linux) i zapamiętuje ścieżkę do `claude`. Usunięcie: `npm run install-host -- --uninstall`.
3. Przeładuj rozszerzenie, w popupie wybierz „Subskrypcja (Claude Code)”. Pod wyborem zobaczysz, czy pomocnik i logowanie działają.

Uwagi:
- Id rozszerzenia jest stałe (klucz w `manifest.json`), więc rejestracja pomocnika nie zależy od ścieżki folderu `extension/`.
- Windows: instalator nie zapisuje jeszcze wpisu w rejestrze. Trzeba go dodać ręcznie: `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.formssolver.host` wskazuje plik manifestu pomocnika.
- Obowiązują limity Twojego planu (okno 5-godzinne i tygodniowe). Po ich wyczerpaniu pytania nie są wysyłane, a popup pokazuje, kiedy limit się odnowi. Możesz wtedy przełączyć się na klucz API.
- Pomocnik uruchamia CLI tylko z narzędziami WebSearch i WebFetch, bez powłoki, plików, serwerów MCP i ustawień użytkownika, w trybie `--safe-mode` (bez Twoich wtyczek, hooków i skilli, więc startuje szybciej), z maksymalnie 4 równoległymi uruchomieniami i limitem 3 minut na pytanie. Zmienne `ANTHROPIC_API_KEY` i `ANTHROPIC_AUTH_TOKEN` są usuwane ze środowiska CLI, żeby nic nie szło na rachunek API.
- Aktualizacje: popup sprawdza nowe wydania na GitHubie i pokazuje „NEW” na ikonie rozszerzenia, gdy jest nowsza wersja. Sprawdza też wersję pomocnika. Gdy jest nieaktualny, pokazuje przycisk „Zaktualizuj pomocnika” (instalacja przez `install.sh`) albo polecenie do uruchomienia (klon gita: `git pull && npm run install-host`).
- Używasz własnego, oficjalnego Claude Code na własnym komputerze. Warunki Twojego planu Anthropic nadal obowiązują.
- Blokada domen (Brainly itd.) w CLI działa przez prompt, odrzucanie takich źródeł przy weryfikacji i regułę odmowy `WebFetch` dla dokładnych hostów. Wyniki wyszukiwania z takich stron nie liczą się jako potwierdzenie.

## Modele
Popup pyta API providera, z jakich modeli może korzystać Twój klucz: `GET /v1/models` u Anthropic i listę modeli Gemini w Google AI Studio (tylko modele tekstowe, które mogą odpowiedzieć na pytanie; modele mowy, obrazów, live i embeddingów są pomijane). W zapytaniu jest tylko klucz w nagłówku. Lista jest zapamiętywana i pobierana ponownie po godzinie, przy otwarciu popupu oraz przy każdej zmianie klucza.

- Zanim dodasz klucz, gdy provider jest nieosiągalny oraz zawsze dla subskrypcji Claude Code (nie ma API modeli), popup pokazuje krótką wbudowaną listę (`src/models.js`) i mówi o tym. Dla Claude Code to aliasy `sonnet` i `opus`, które CLI zamienia na najnowszy model danej rodziny, więc lista się nie starzeje.
- Jeśli wybrany przez Ciebie model zniknie z listy providera, używany jest domyślny providera.
- Google AI Studio jest wywoływane dopiero po Twojej zgodzie na jego adres w oknie przeglądarki. Popup pokazuje, dokąd trafią klucz, treść pytań i obrazki, i daje przycisk proszący Chrome o dostęp do tego jednego adresu. Do czasu zgody nic nie jest wysyłane.
- Google AI Studio nie ma wyszukiwarki, więc odpowiada z wiedzy modelu, a odpowiedzi faktograficzne zostają oznaczone jako niezweryfikowane. Dlatego nie używaj go na formularzach, których nie wolno Ci udostępniać osobom trzecim.

Skrót `Alt+Shift+G` włącza i wyłącza rozszerzenie. Logi (odpowiedź, źródła, `verified`) są w konsoli service workera: `chrome://extensions` → Forms Solver → „service worker”.

## Tryb dev
Otwórz szczegóły rozszerzenia (`chrome://extensions`, potem „Szczegóły” i „Opcje rozszerzenia”), włącz „tryb dev”, odśwież formularz. Strona pokazuje każde pytanie ze stanem (w kolejce, w toku, gotowe, niezweryfikowane, błąd, odrzucone) i pełną oś zdarzeń: wykrycie na stronie, kolejkę (ile czekało), dokładny prompt wysłany do Claude (obrazki jako notatka o rozmiarze, bez base64), każdą rundę z feedbackiem, wyszukiwania i pobrane strony (tryb subskrypcji), odpowiedź i źródła. Log (ostatnie 600 zdarzeń) jest tylko lokalnie w `chrome.storage.local`, a klucza API w nim nie ma. „Kopiuj JSON” kopiuje całość do schowka.

## Testy
```
npm test        # parser (na zapisanym HTML formularza) + reguły zaufania źródeł
npm run e2e     # Chromium + rozszerzenie + prawdziwe API; klucz z env albo z pliku .env
E2E_BACKEND=subscription npm run e2e   # to samo przez Claude Code (bez klucza); pomijane, gdy CLI nie jest zalogowane
```
Przed pierwszym uruchomieniem testów przeglądarkowych: `npx playwright install chromium`.

## Zastrzeżenie

Forms Solver jest niezależnym, nieoficjalnym projektem. Nie jest powiązany z firmą Anthropic, przez nią popierany ani sponsorowany. „Anthropic” i „Claude” są znakami towarowymi Anthropic, PBC i są tu użyte wyłącznie do wskazania usługi, z którą współpracuje rozszerzenie.

## Licencja

[MIT](LICENSE)

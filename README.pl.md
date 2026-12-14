# Forms Solver

[English](README.md)

Rozszerzenie Chrome (MV3), które rozwiązuje pytania w Google Forms przy pomocy Claude.

- **Pole tekstowe / data / czas**: kliknięcie w pole wpisuje odpowiedź.
- **Radio / checkbox / lista / skala / siatka**: najechanie kursorem na poprawną opcję ją zaznacza (błędne są ignorowane, nic nie jest odznaczane).
- Wszystkie pytania są rozwiązywane w tle od razu po otwarciu formularza. Na stronie nie ma żadnego UI.
- Obrazki z pytań i opcji trafiają do modelu.
- Model sprawdza odpowiedzi w sieci. Jeśli czegoś nie wie, od razu szuka. Strony typu Brainly, ściągi i social media są zablokowane. Odpowiedź uznaje się za potwierdzoną, gdy wspiera ją 1 źródło autorytatywne albo 2 niezależne domeny (sprawdza to kod, nie tylko prompt).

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
```
npm install
npm run osv     # sprawdza wszystkie paczki w osv.dev
npm run build   # src/ -> extension/
```
W Chrome otwórz `chrome://extensions`, włącz tryb dewelopera, kliknij „Załaduj rozpakowane” i wskaż folder `extension/`. Potem w popupie rozszerzenia wybierz źródło odpowiedzi: wklej klucz Anthropic API („Klucz API”) albo użyj subskrypcji („Subskrypcja”, patrz niżej).

## Tryb „Subskrypcja” (bez klucza API)
Odpowiedzi mogą przychodzić z Twojej subskrypcji Claude zamiast z płatnego API. Rozszerzenie nie dotyka tokenów logowania: przez Chrome Native Messaging rozmawia z małym lokalnym pomocnikiem (`host/`), który uruchamia oficjalne `claude -p` na Twoim koncie. Wyszukiwanie i weryfikacja źródeł działają tak samo jak w trybie API.

1. Zainstaluj Claude Code i zaloguj się (uruchom `claude`, potem `/login`).
2. Wybierz „Subskrypcja” w popupie i wklej pokazaną komendę w terminal (`curl -fsSL https://raw.githubusercontent.com/ddxnl/claudiusz/main/scripts/install.sh | sh`; pobiera pomocnika do `~/.forms-solver`). Z klonu repo to samo robi `npm run install-host`. Skrypt rejestruje pomocnika we wszystkich wykrytych przeglądarkach Chromium (Chrome, Chromium, Helium, Brave, Edge; macOS i Linux) i zapamiętuje ścieżkę do `claude`. Usunięcie: `npm run install-host -- --uninstall`.
3. Przeładuj rozszerzenie, w popupie wybierz „Subskrypcja (Claude Code)”. Pod wyborem zobaczysz, czy pomocnik i logowanie działają.

Uwagi:
- Id rozszerzenia jest stałe (klucz w `manifest.json`), więc rejestracja pomocnika nie zależy od ścieżki folderu `extension/`.
- Windows: instalator nie zapisuje jeszcze wpisu w rejestrze. Trzeba go dodać ręcznie: `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.formssolver.host` wskazuje plik manifestu pomocnika.
- Obowiązują limity Twojego planu (okno 5-godzinne i tygodniowe). Po ich wyczerpaniu pytania nie są wysyłane, a popup pokazuje, kiedy limit się odnowi. Możesz wtedy przełączyć się na klucz API.
- Pomocnik uruchamia CLI tylko z narzędziami WebSearch i WebFetch, bez powłoki, plików, serwerów MCP i ustawień użytkownika, z maksymalnie 2 równoległymi uruchomieniami i limitem 3 minut na pytanie. Zmienne `ANTHROPIC_API_KEY` i `ANTHROPIC_AUTH_TOKEN` są usuwane ze środowiska CLI, żeby nic nie szło na rachunek API.
- Używasz własnego, oficjalnego Claude Code na własnym komputerze. Warunki Twojego planu Anthropic nadal obowiązują.
- Blokada domen (Brainly itd.) w CLI działa przez prompt, odrzucanie takich źródeł przy weryfikacji i regułę odmowy `WebFetch` dla dokładnych hostów. Wyniki wyszukiwania z takich stron nie liczą się jako potwierdzenie.

## Lista modeli
Źródła odpowiedzi i modele w popupie pochodzą z [`public/models.json`](public/models.json). Rozszerzenie pobiera ten plik z GitHub Pages (`https://ddxnl.github.io/claudiusz/models.json`, adres jest w `src/remote-config.js`) przy każdym starcie przeglądarki oraz po instalacji i przeładowaniu. Kopia jest wbudowana w rozszerzenie, a ostatnie poprawne pobranie jest zapamiętane, więc popup działa też offline i gdy pobranie się nie uda.

Wbudowani providerzy to `api` (Anthropic), `subscription` (Claude Code) i `aistudio` (Google AI Studio, z kluczem utworzonym właśnie tam). Plik wybiera ich modele, a ich adresy są na stałe w rozszerzeniu (`VENDORS` w `src/remote-config.js`), więc plik nie może ich przekierować. Każdy inny provider jest własny i wymaga pełnego opisu:

```json
{
  "id": "school",
  "protocol": "openai",
  "label": "Brama szkolna",
  "baseUrl": "https://llm.school.example/v1",
  "models": [{ "id": "llama3.1:8b", "label": "Llama 3.1 8B", "default": true }]
}
```

- `protocol: "openai"` oznacza API Chat Completions (`POST {baseUrl}/chat/completions` z wywoływaniem funkcji; obrazki wymagają modelu z obsługą wizji). Zwykłe `http` jest dozwolone tylko dla `localhost` i `127.0.0.1`, więc lokalna Ollama albo LM Studio działają.
- Gdy pierwszy raz wybierzesz providera innego niż Anthropic, popup pokaże, dokąd trafią klucz, treść pytań i obrazki, i da przycisk proszący Chrome o dostęp do tego jednego adresu. Do czasu Twojej zgody nic nie jest wysyłane.
- Klucz API jest zapisywany razem z adresem, dla którego go wpisano. Jeśli lista przeniesie providera pod inny adres, klucz nie będzie używany, dopóki nie wpiszesz go ponownie.
- Model może mieć `"reasoning": true`. Dopiero wtedy ustawienie „effort” jest do niego wysyłane (i pokazywane w popupie).
- Id modelu może zawierać litery, cyfry i znaki `. _ : / @ -` i nie może zaczynać się od myślnika, a etykiety to krótki zwykły tekst. Wszystko, co nie spełnia reguł, jest pomijane, więc plik nie może dodać kodu ani zmienić adresów wbudowanych providerów.
- Jeśli wybrany przez Ciebie model zniknie z listy, używany jest domyślny z listy.
- Providerzy inni niż Anthropic nie mają wyszukiwarki: odpowiadają z wiedzy modelu, a odpowiedzi faktograficzne zostają oznaczone jako niezweryfikowane. Treść pytań i obrazki trafiają do wybranego providera, więc nie używaj tego na formularzach, których nie wolno Ci udostępniać osobom trzecim.
- To zwykłe zapytanie GET bez ciasteczek, referera i jakichkolwiek informacji o Tobie lub formularzach. GitHub widzi zwykłe dane połączenia (adres IP).
- Żeby opublikować zmianę, edytuj `public/models.json` i niech GitHub Pages publikuje folder `public/`. `npm test` sprawdza, czy plik jest poprawny.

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

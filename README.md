# Forms Solver

Rozszerzenie Chrome (MV3), które rozwiązuje pytania w Google Forms przy pomocy Claude.

- **Pole tekstowe / data / czas**: kliknięcie w pole wpisuje odpowiedź.
- **Radio / checkbox / lista / skala / siatka**: najechanie kursorem na poprawną opcję ją zaznacza (błędne są ignorowane, nic nie jest odznaczane).
- Wszystkie pytania są rozwiązywane w tle od razu po otwarciu formularza. Na stronie nie ma żadnego UI.
- Obrazki z pytań i opcji trafiają do modelu.
- Model sprawdza odpowiedzi w sieci. Jeśli czegoś nie wie, od razu szuka. Strony typu Brainly, ściągi i social media są zablokowane. Odpowiedź uznaje się za potwierdzoną, gdy wspiera ją 1 źródło autorytatywne albo 2 niezależne domeny (sprawdza to kod, nie tylko prompt).

## Instalacja
```
npm install
npm run osv     # sprawdza wszystkie paczki w osv.dev
npm run build   # src/ -> extension/
```
W Chrome otwórz `chrome://extensions`, włącz tryb dewelopera, kliknij „Załaduj rozpakowane” i wskaż folder `extension/`. Potem w popupie rozszerzenia wklej klucz Anthropic API.

Skrót `Alt+Shift+G` włącza i wyłącza rozszerzenie. Logi (odpowiedź, źródła, `verified`) są w konsoli service workera: `chrome://extensions` → Forms Solver → „service worker”.

## Testy
```
npm test        # parser (na zapisanym HTML formularza) + reguły zaufania źródeł
npm run e2e     # Chromium + rozszerzenie + prawdziwe API; klucz z env albo z pliku .env
```

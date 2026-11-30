# BolHisaab: voice-first ledger for kirana stores

Speak a sale, udhaar or payment in Hindi/English/Hinglish. The app reads it back, saves it only after "haan", tracks customer balances and stock, and exports a sheet (CSV, opens in Excel).

Run: `docker compose up` then open http://localhost:8080 (Chrome, allow the mic).
No API keys needed: speech uses the browser's built-in speech recognition and a rule-based Hinglish parser. Typing box works as a fallback.

Try: "Ramesh ko 1 kilo chawal diya, 40 mile" / "Ramesh ne 25 diye" / "Sita ko 500 ka saman udhaar" / "50 kilo chawal aaya, 3000 ka" / "Chawal ab 70 kilo" / "Ramesh ka kitna baaki hai?" / "Aaj ka hisaab" / "Pichhli entry hatao".

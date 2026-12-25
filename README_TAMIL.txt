TN NHMEF – தற்போதைய உறுப்பினர் கட்டண BUILD

கட்டண விதிகள்:
1. ₹100 திட்டம்: ஒவ்வொரு மாதமும் ₹100; Member ID / அட்டை இல்லை.
2. ₹500 முழு உறுப்பினர்: நிர்வாக ஒப்புதலுக்குப் பிறகு தொடர்ச்சியான TNNHMEF Member ID மற்றும் 4 மாத அட்டை.
3. Renewal: ₹400; பழைய Member ID மாறாது; ஒப்புதலுக்குப் பிறகு மேலும் 4 மாதங்கள்.

Admin Dashboard:
- உறுப்பினர் விண்ணப்பம் மற்றும் Renewal approval.
- ₹100 மாதாந்திர கட்டண நிலுவை, approval / rejection.
- நிலுவைத் தொகை மற்றும் கட்டண CSV பதிவிறக்கம்.
- உறுப்பினர் CSV, PDF ஆக Print / Save (Card மற்றும் Receipt).
- மாவட்ட நிர்வாகி விவரம், அறிவிப்புகள்.

Database:
- DATABASE_URL இருந்தால் PostgreSQL (Neon) பயன்படுத்தப்படும்.
- தற்போதைய tnnhmef_app_state தரவு load செய்யப்படும்; புதிய payments array அதே state-ல் சேமிக்கப்படும்.
- DATABASE_URL இல்லாத local development-ல் மட்டுமே data/store.json fallback.

பாதுகாப்பு:
- .env மற்றும் credentials ZIP-ல் சேர்க்கப்படவில்லை.
- WhatsApp மூலம் ரசீது அல்லது உறுப்பினர் அட்டை தானாக அனுப்பும் வசதி இல்லை.
- UPI பரிவர்த்தனை தானாக verify ஆகாது; Admin வங்கி பதிவைச் சரிபார்த்து approve செய்ய வேண்டும்.

Deployment:
- Render Start Command: yarn start (அல்லது npm start)
- Node.js 18+
- Render Environment Variables-ஐ தற்போதைய சேவையிலேயே வைத்திருக்கவும்.

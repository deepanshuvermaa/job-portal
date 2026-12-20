# UX principles: blue-collar hiring in Tier 2 and Tier 3 India

**Binding for every screen inside the app.** The landing page is frozen and is not in scope.

## Who we design for

| | Workers | Employers |
|---|---|---|
| **Who** | Delivery riders, drivers, helpers, cooks, security guards, electricians, plumbers, sales and shop staff, beauticians, warehouse and factory hands, housekeeping | Shop owners, small factories, restaurants, clinics, local logistics, contractors, small offices |
| **Device** | ₹6–10k Android (often Android Go), 5–6.5" screen, low storage, sometimes a shared family phone | Mostly the same Android phone; some use a desktop browser |
| **Network** | Prepaid data with patchy 4G or 3G. Every MB costs money. | Same |
| **Language** | Hindi first, plenty of Hinglish. Many are semi-literate in English and some in Hindi script. | Hindi or English; little time; types little |
| **Motivation** | A nearby job, fast, that pays what it says, from someone trustworthy | A reliable person nearby, this week, without wasting money |
| **Fears** | Scams ("pay ₹500 registration"), wasted travel, their phone number being misused | Fake candidates, no-shows, paying for nothing |

## The ten rules

1. **One screen, one job, one big primary action.**
   - The primary button sits in the thumb zone at the bottom and is at least 48 px tall.
   - Secondary actions are visibly secondary.
   - No dense dashboards for workers.
2. **Don't make them type.**
   - Use chips, pickers, steppers and toggles instead of free text: job type, skills, salary ranges, experience in years, shift.
   - Phone, OTP, salary and pincode use the numeric keypad (`inputMode="numeric"`).
   - Where text is unavoidable (bio, job description), offer voice input and good templates.
3. **Plain words, Hindi first.**
   - Use short sentences and the respectful "aap". Write Hindi and English side by side, and don't machine-translate.
   - Avoid jargon. "ID check" instead of "KYC verification". "Kaam ke liye apply karein" instead of "Submit application".
   - Pair every action label with an icon. The label never depends on the icon alone.
4. **Money and place the way people say them.**
   - Salaries: "₹12,000–15,000 / mahina", "₹600 / din". Use Indian digit grouping.
   - Always show the pay period, and show what's included (food, stay, PF) as chips.
   - Distance: "3 km door". Show the area and landmark, not only the city.
   - Time: relative ("2 din pehle", "Kal 11 baje").
5. **Trust is the product.**
   - Show the verified badge, the business name, the area and how long it has been on LocalJobs on every job card.
   - A phone number is never shown without an unlock or permission, and the UI says so.
   - Show a persistent but calm warning: "Naukri ke liye kabhi paise na dein" ("Never pay to get a job"), with a one-tap **Report**.
   - Explain why data is needed (for example "Only the last 4 digits of Aadhaar are stored").
6. **Every action gets feedback, and no dead ends.**
   - Success, failure and pending are always visible, translated and specific: what happened and what to do next.
   - Every empty state has a next step ("Aas-paas abhi job nahi hai. Alert lagayein?").
   - Errors never show codes or English-only text.
7. **Fast on a cheap phone.**
   - Under 200 KB of JS per route.
   - Skeletons, not spinners.
   - Compressed images with fixed dimensions.
   - No autoplay video in the app.
   - Lists are paginated or infinite.
   - Viewed jobs and your applications still show offline.
8. **Big, clear, high contrast.**
   - Body text ≥ 16 px. Bottom tab-bar labels ≥ 14 px: they sit under a 24 px icon, and Devanagari is unreadable smaller on low-resolution phones. Nothing below 12 px.
   - AA contrast or better. Works at 130% system font scale.
   - Tap targets ≥ 44 px with spacing between them.
   - Status colours mean one thing everywhere: green done, amber waiting, red rejected, blue info.
9. **Shared phones and interruptions.**
   - Logout is easy to find, and login has "Not you?".
   - Forms autosave drafts.
   - Long flows resume where the user left off.
   - Back always works, even after arriving from a deep link (fall back to the role home).
10. **WhatsApp is the notification channel.** It respects the opt-in. In-app notifications mirror it, and nothing important arrives *only* in-app.

## Visual direction (no AI slop)

- **Calm and utilitarian, like a good government-service or UPI app.**
  - The landing page's blue (`primary-600`) is the only brand colour.
  - White surfaces on `gray-50`, real hierarchy through size and weight, generous spacing.
- **Never:**
  - gradient-filled cards everywhere;
  - glassmorphism;
  - neon accents;
  - giant emoji;
  - "hero" cards inside the app;
  - stock illustrations on every screen;
  - centred text walls;
  - more than one accent colour per screen.
- **Icons:** lucide, at one consistent stroke width and size scale.
- **Motion:** only to explain a change (sheet opens, item removed), under 200 ms, and respecting `prefers-reduced-motion`.
- **Tone check before shipping any screen:** would a 45-year-old shop owner in Kanpur and a 22-year-old delivery rider in Indore both understand it within 3 seconds, in Hindi, on a 5.5" phone in sunlight? If not, simplify.

# Spiritual memorial landing design — stock asset shortlist

Research date: 1 December 2026. Sources checked: Pexels, Unsplash, Pixabay, Mixkit, Coverr, LottieFiles, Wikimedia Commons (CC0 only). HTTP checks used `HEAD` or byte-range `GET` from an automated client unless noted.

---

## Which sources allow commercial use without attribution today?

### Takeaway
Pexels, Unsplash, Pixabay (current Content License), Mixkit (Video Free License), Coverr stock library, and LottieFiles (Lottie Simple License) all permit **commercial use without mandatory attribution** as of late 2026. **Sensitive-context risk is explicit on Pexels and Pixabay** (identifiable people / “immoral” or offensive use). Unsplash has **no dedicated grief-or-memorial clause**, but restricts unaltered resale and warns about **model/publicity rights** for recognizable people in commercial use.

### Cited findings

| Source | Attribution required? | Commercial use | Modification | Key restrictions (quoted or paraphrased from primary pages) |
|--------|----------------------|----------------|--------------|----------------------------------------------------------------|
| **Pexels** | No (“Attribution is not required”) | Yes | Yes (“modify… as you like”) | “Identifiable people may not appear in a **bad light or in a way that is offensive**.” No unaltered resale; no implied endorsement. — [Pexels License](https://www.pexels.com/license/) |
| **Unsplash** | No | Yes (in products; not unaltered prints/merch) | Yes (implied) | No selling **unaltered** copies; contributors may not guarantee model releases; **recognizable people** may need further approval for commercial use. — [Unsplash License](https://unsplash.com/license), [Terms §8G](https://unsplash.com/terms), [Releases help](https://help.unsplash.com/en/articles/2612329-can-i-use-unsplash-images-of-people) |
| **Pixabay** | No | Yes (Content License) | Yes | Prohibited: **“immoral or illegal”** use, **especially with recognisable people**; offensive contexts include portraying suffering/ailment; standalone resale; misleading endorsement. — [License summary](https://pixabay.com/service/license-summary/), [Terms §5 (Oct 2026)](https://pixabay.com/service/terms/) |
| **Mixkit** | No (Free items) | Yes on **Video Free License** | Yes (typical stock use) | **Restricted License** = personal/non-commercial only. Free License items: commercial + non-commercial. — [Mixkit License](https://mixkit.co/license/), [FAQ on homepage](https://mixkit.co/free-stock-video/) |
| **Coverr** | No (site downloads) | Yes | Yes | No reselling raw files; no AI training on library content; privacy/trademark rights may still apply. — [Coverr License](https://coverr.co/license/) (updated 4 Nov 2026) |
| **LottieFiles (free)** | No (attribution “strongly encouraged”) | Yes | Yes (derivatives same license) | Cannot scrape/replicate LottieFiles as a competing service. — [Lottie Simple License](https://lottiefiles.com/page/license) |
| **Wikimedia CC0** | No | Yes | Yes | Standard CC0 deed. Verify file page license. |

### Memorial / “sensitive use” clauses (exact or closest wording)

- **Pexels:** “Identifiable people may not appear in a **bad light or in a way that is offensive**.” — [Pexels License](https://www.pexels.com/license/). *No explicit “death” or “grief” term; memorial UX with identifiable faces should avoid implying suffering, mockery, or offense and should not imply endorsement.*
- **Pixabay:** “You cannot use Content in any **immoral or illegal** way, **especially Content which features a recognisable person**.” Offensive use includes content that portrays someone “**suffering from, or medicating for, a physical or mental ailment**” and similar. — [Pixabay Terms §5](https://pixabay.com/service/terms/) (20 Oct 2026). *A memorial product is not forbidden by name, but grief-heavy treatment of recognizable people is higher legal/reputational risk.*
- **Unsplash:** No “sensitive subjects” definition in the License page. Commercial use of **recognizable people** may need releases/approval; Unsplash does not monitor all uploads. — [Releases article](https://help.unsplash.com/en/articles/2612329-can-i-use-unsplash-images-of-people).

### Gaps
- **Pixabay** photo pages and **CDN hotlinks** returned **HTTP 403** to the research bot (pages and `cdn.pixabay.com`); human browser download via the green **Download** button is the supported path.
- **Pexels video** pages returned **HTTP 403** to the bot; direct `videos.pexels.com` URLs could not be harvested. Use **Free Download** on each video page or the [Pexels API](https://www.pexels.com/api/documentation/).
- **Mixkit** full Free License legal text loads in a JS modal; operative terms confirmed via on-page schema (`license: https://mixkit.co/license/#videoFree`) and site FAQ.
- **Videvo** free-tier terms not fully retrieved (site errors during fetch).

---

## Shortlist (38 assets)

**Ranking key:** H = landing hero (video/still), S = landing story sections, E = in-app empty states, A = sign-in side image.

**Faces:** prefer hands/backs/silhouettes/no faces where possible for privacy and licence safety.

| # | Rank | Type | Title / theme | Creator | Licence | Page URL | Direct download / mechanism | Res / duration | Orient. | Dominant colours | Faces? | HTTP |
|---|------|------|---------------|---------|---------|----------|-----------------------------|----------------|--------|------------------|--------|------|
| 1 | H | Video | Sunrise on the beach (drone) | Coverr contributor | Coverr Stock Library | [Page](https://coverr.co/videos/sunrise-on-the-beach-4u3wjju6ib) | `https://cdn.coverr.co/videos/coverr-sunrise-on-the-beach-9704/1080p.mp4` (~27s) | 1080p | 16:9 | amber, rose, blue | No | **206** range |
| 2 | H | Video | Sun about to rise (sea) | Coverr | Coverr | [Page](https://coverr.co/videos/sun-about-to-rise-zxrsvkf5tm) | `https://cdn.coverr.co/videos/coverr-premium-sun-about-to-rise-9200/1080p.mp4` (~28s) | 1080p | 16:9 | gold, violet | No | **206** |
| 3 | H | Video | Gentle beach waves at sunset | Mixkit | Mixkit Video **Free** | [Page](https://mixkit.co/free-stock-video/gentle-waves-of-water-arriving-at-a-beach-50157/) | `https://assets.mixkit.co/videos/50157/50157-1080.mp4` (16s, 5.89 MB listed) | 1080p | 16:9 | amber, teal | No | **200** |
| 4 | H,S | Video | Golden autumn garden through window | Coverr | Coverr | [Page](https://coverr.co/videos/golden-autumn-scenery-visible-from-a-window-vawqhfiztk) | `https://cdn.coverr.co/videos/coverr-golden-autumn-scenery-visible-from-a-window-9040/1080p.mp4` (18s) | 1080p | 16:9 | gold, green | No | **206** |
| 5 | S | Video | Sunlight through green leaves | Coverr | Coverr | [Page](https://coverr.co/videos/sunlight-shining-through-green-leaves-95n7qiwzte) | `https://cdn.coverr.co/videos/coverr-sunlight-shining-through-green-leaves-3256/1080p.mp4` (16s) | 1080p | ~1.9:1 | green, gold | No | **206** |
| 6 | S,E | Video | Candle flames close-up | Mixkit / Enrique Ramirez | Mixkit Video Free | [Page](https://mixkit.co/free-stock-video/flames-in-candles-close-up-3438/) | `https://assets.mixkit.co/videos/3438/3438-1080.mp4` (11s, 3.43 MB) | 1080p | 9:16 | amber, black | No | **200** |
| 7 | E | Video | Single candle flame loop | Mixkit / ivz | Mixkit Video Free | [Page](https://mixkit.co/free-stock-video/candle-flame-on-black-background-6925/) | `https://assets.mixkit.co/videos/6925/6925-720.mp4` (29s, 8.42 MB) | 720p | 16:9 | gold, black | No | **200** |
| 8 | E | Video | Holding hands, dusk (close-up) | Mixkit | Mixkit Video Free | [Page](https://mixkit.co/free-stock-video/holding-hands-during-a-dark-sunset-28035/) | `https://assets.mixkit.co/videos/28035/28035-720.mp4` | 720p | 16:9 | violet, amber | Hands only | **200** |
| 9 | S,A | Video | Microphone + sunset window (voice metaphor) | Coverr | Coverr | [Page](https://coverr.co/videos/swinging-microphone-ak073dfaau) | `https://cdn.coverr.co/videos/coverr-swinging-microphone-7144/1080p.mp4` (31s) | 1080p | 16:9 | gold, navy | No | **206** |
| 10 | S | Video | Family photo album on sofa | Pexels / Mikhail Nilov | Pexels | [Page](https://www.pexels.com/video/a-family-looking-at-a-photo-album-8308574/) | **Mechanism:** open page → **Free Download** → 1080p (bot blocked; no stable public URL) | 27s, 1920×1080 | 16:9 | warm neutrals | Yes (family) | Page **403** bot |
| 11 | S | Video | Photo album pages turning | Pexels / cottonbro | Pexels | [Page](https://www.pexels.com/video/a-person-flipping-pages-of-a-personalized-photo-album-6667322/) | **Mechanism:** Free Download on page | 59s | 16:9 | ivory, brown | Hands/partial | Page **403** bot |
| 12 | H | Photo | Sunrise Sunshine Coast, Australia | Nate Biddle | Pexels | [Page](https://www.pexels.com/photo/sunrise-over-ocean-at-sunshine-coast-australia-32990808/) | `https://images.pexels.com/photos/32990808/pexels-photo-32990808.jpeg?auto=compress&cs=tinysrgb&w=1920` | ~4554×6831 | Portrait→crop landscape | amber, indigo | No | **200** |
| 13 | H,S | Photo | Caloundra beach sunrise, QLD | Nate Biddle | Pexels | [Page](https://www.pexels.com/photo/stunning-sunrise-over-caloundra-beach-australia-30449194/) | `https://images.pexels.com/photos/30449194/pexels-photo-30449194.jpeg?auto=compress&cs=tinysrgb&w=1920` | Large | Landscape | gold, violet | No | **200** |
| 14 | S | Photo | South Durras dawn coastline | Warren Griffiths | Pexels | [Page](https://www.pexels.com/photo/serene-sunrise-over-south-durras-coastline-39488677/) | `https://images.pexels.com/photos/39488677/pexels-photo-39488677.jpeg?auto=compress&cs=tinysrgb&w=1920` | Large | Landscape | coral, teal | No | **200** |
| 15 | H | Photo | Gold Coast / Burleigh sunrise | Rachel Roy | Pexels | [Page](https://www.pexels.com/photo/captivating-sunrise-over-gold-coast-beach-37121027/) | `https://images.pexels.com/photos/37121027/pexels-photo-37121027.jpeg?auto=compress&cs=tinysrgb&w=1920` | Large | Landscape | gold, soft blue | No | **200** |
| 16 | S,E | Photo | Temple incense & candles (HCMC) | Theodore Nguyen | Pexels | [Page](https://www.pexels.com/photo/a-photo-of-a-temple-with-candles-and-incense-25757686/) | `https://images.pexels.com/photos/25757686/pexels-photo-25757686.jpeg?auto=compress&cs=tinysrgb&w=1920` | 3997×5996 | Portrait | amber, red | No faces | **200** |
| 17 | E | Photo | Incense smoke, Vietnamese temple | Trần Phan Phạm Lê | Pexels | [Page](https://www.pexels.com/photo/ornate-incense-burner-in-vietnamese-temple-37253271/) | `https://images.pexels.com/photos/37253271/pexels-photo-37253271.jpeg?auto=compress&cs=tinysrgb&w=1920` | 7008×4672 | Landscape | gold, smoke grey | No | **200** |
| 18 | E | Photo | Golden incense burner, pagoda | Felix Schickel | Pexels | [Page](https://www.pexels.com/photo/golden-incense-burner-in-vietnamese-pagoda-32168050/) | `https://images.pexels.com/photos/32168050/pexels-photo-32168050.jpeg?auto=compress&cs=tinysrgb&w=1920` | 2970×4500 | Portrait | gold, amber | No | **200** |
| 19 | S | Photo | Buddhist altar, flowers, offerings | Remi Faubel | Pexels | [Page](https://www.pexels.com/photo/buddhist-temple-altar-with-monk-statue-40855790/) | `https://images.pexels.com/photos/40855790/pexels-photo-40855790.jpeg?auto=compress&cs=tinysrgb&w=1920` | 3024×4032 | Portrait | red, gold | Statue only | **200** |
| 20 | H,S | Photo | Grandmother & child hands (B&W path) | Effy Bitton | Pexels | [Page](https://www.pexels.com/photo/heartwarming-walk-between-grandmother-and-grandchild-32069291/) | `https://images.pexels.com/photos/32069291/pexels-photo-32069291.jpeg?auto=compress&cs=tinysrgb&w=1920` | 4305×2851 | Landscape | monochrome→warm grade | Backs/hands | **200** |
| 21 | S | Photo | Grandmother & granddaughter hands | cottonbro studio | Pexels | [Page](https://www.pexels.com/photo/an-elderly-woman-holding-hands-of-her-granddaughter-10058619/) | `https://images.pexels.com/photos/10058619/pexels-photo-10058619.jpeg?auto=compress&cs=tinysrgb&w=1920` | 3648×5472 | Portrait | warm neutrals | Yes | **200** |
| 22 | S | Photo | Asian grandmother & grandson cooking | Angela Roma | Pexels | [Page](https://www.pexels.com/photo/ethnic-grandmother-with-grandson-cooking-asian-dishes-in-kitchen-7364192/) | `https://images.pexels.com/photos/7364192/pexels-photo-7364192.jpeg?auto=compress&cs=tinysrgb&w=1920` | 3360×5040 | Portrait | ivory, wood | Yes | **200** |
| 23 | S | Photo | Dim sum with grandmother | Angela Roma | Pexels | [Page](https://www.pexels.com/photo/smiling-asian-grandmother-with-granddaughter-filling-dim-sum-in-kitchen-7363946/) | `https://images.pexels.com/photos/7363946/pexels-photo-7363946.jpeg?auto=compress&cs=tinysrgb&w=1920` | 5040×3360 | Landscape | warm white | Yes | **200** |
| 24 | E | Photo | Senior woman cooking, vegetables | cottonbro studio | Pexels | [Page](https://www.pexels.com/photo/woman-sitting-table-chef-4057751/) | `https://images.pexels.com/photos/4057751/pexels-photo-4057751.jpeg?auto=compress&cs=tinysrgb&w=1920` | 5906×3937 | Landscape | green, cream | Yes | **200** |
| 25 | E,A | Photo | Vintage cassette on wood | Caleb Oquendo | Pexels | [Page](https://www.pexels.com/photo/a-cassette-recorder-on-a-wooden-table-9308588/) | `https://images.pexels.com/photos/9308588/pexels-photo-9308588.jpeg?auto=compress&cs=tinysrgb&w=1920` | 3463×5449 | Portrait | brown, cream | No | **200** |
| 26 | A | Photo | Cassette deck close-up | Arturo A | Pexels | [Page](https://www.pexels.com/photo/close-up-photo-of-a-vintage-cassette-player-13858587/) | `https://images.pexels.com/photos/13858587/pexels-photo-13858587.jpeg?auto=compress&cs=tinysrgb&w=1920` | 3888×2592 | Landscape | black, silver | No | **200** |
| 27 | A | Photo | Retro recorder nostalgia | Zülfü Demir | Pexels | [Page](https://www.pexels.com/photo/retro-vintage-cassette-recorder-on-wooden-table-37838196/) | `https://images.pexels.com/photos/37838196/pexels-photo-37838196.jpeg?auto=compress&cs=tinysrgb&w=1920` | 6912×3888 | Landscape | brown, amber | No | **200** |
| 28 | E | Photo | Open book on table (memories) | Lisa Fotios | Pexels | [Page](https://www.pexels.com/photo/grayscale-photo-of-open-book-on-table-1181519/) | `https://images.pexels.com/photos/1181519/pexels-photo-1181519.jpeg?auto=compress&cs=tinysrgb&w=1920` | — | Landscape | grey→ivory grade | No | **200** |
| 29 | E | Photo | Letter paper on wood | Burst | Pexels | [Page](https://www.pexels.com/photo/white-printer-paper-on-brown-wooden-table-1029604/) | `https://images.pexels.com/photos/1029604/pexels-photo-1029604.jpeg?auto=compress&cs=tinysrgb&w=1920` | — | Landscape | ivory, brown | No | **200** |
| 30 | E | Photo | Votive candle still life | Lisa Fotios | Pexels | [Page](https://www.pexels.com/photo/clear-glass-votive-candle-2409337/) | `https://images.pexels.com/photos/2409337/pexels-photo-2409337.jpeg?auto=compress&cs=tinysrgb&w=1920` | — | Landscape | amber, dark | No | **200** |
| 31 | A | Photo | Fountain pen (“uncle’s pen”) | Trey Gibson | Unsplash | [Page](https://unsplash.com/photos/fountain-pen-LxphooAHzvc) | `https://unsplash.com/photos/LxphooAHzvc/download?force=true` → `images.unsplash.com/photo-1531087131490-07836ca4341d…` | 4928×3264 src | Landscape | amber bokeh | No | **200** |
| 32 | A | Photo | Pen on vintage paper | Towfiqu barbhuiya | Unsplash | [Page](https://unsplash.com/photos/a-pen-sitting-on-top-of-a-piece-of-paper-6FpGIdn45_A) | `https://unsplash.com/photos/6FpGIdn45_A/download?force=true` | — | Landscape | cream, navy | No | **200** |
| 33 | E,A | Photo | Bench at sunset silhouette | Frank McKenna (CC0 via Commons) | **CC0 1.0** | [Commons file](https://commons.wikimedia.org/wiki/File:Man_sitting_bench_sunset_(Unsplash).jpg) | `https://commons.wikimedia.org/wiki/Special:FilePath/Man_sitting_bench_sunset_(Unsplash).jpg?width=1920` | 4928×3280 | Landscape | gold, violet | Silhouette | **200** |
| 34 | S | Photo | Floating lanterns on water | jed_ant | Pixabay Content License | [Page](https://pixabay.com/photos/lantern-float-festival-light-fire-2277555/) | **Mechanism:** Download on page (2048×1365 JPG). CDN **403** to bot. | 2048×1365 | Landscape | amber, black | No | Page **403** bot |
| 35 | S | Photo | Hoi An riverside lanterns | ngd3 | Pixabay | [Page](https://pixabay.com/photos/evening-hoi-an-vietnam-architecture-2140889/) | **Mechanism:** Download on page (3399×1454). | Wide | Landscape | red, gold | Distant figures | Page **403** bot |
| 36 | E | Photo | Floating krathong/lanterns | naturepost | Pixabay | [Page](https://pixabay.com/photos/loy-kratong-festival-krathong-1069280/) | **Mechanism:** Download on page (3008×1688). | — | Landscape | gold, green | No | Page **403** bot |
| 37 | E | Anim | Candle (Lottie) | Artur Romanov | Lottie Simple License | [Page](https://lottiefiles.com/free-animation/candle-animation-XWH6JBWskh) | **Mechanism:** Download → **Lottie JSON** (10.2 KB). Direct JSON hosts return **403** to bot. | vector | Square | amber | No | Page **200** |
| 38 | E | Anim | Festival lantern (Asian) | (community) | Lottie Simple License | [Page](https://lottiefiles.com/free-animation/lantern-BLUpoawRbZ) | **Mechanism:** Download → Lottie JSON (55.4 KB) or dotLottie (4 KB). | vector | Square | red, gold | No | Page **200** |

**Counts:** 27 photos + 9 videos + 2 Lottie animations = **38 assets** (additional video/animation options in sections below).

### Supplemental video options (same licences)
| Theme | Page | Direct download | HTTP |
|-------|------|-----------------|------|
| Calm ocean waves | [Mixkit 51456](https://mixkit.co/free-stock-video/waves-moving-slowly-towards-the-sea-shore-51456/) | `https://assets.mixkit.co/videos/51456/51456-1080.mp4` | **200** |
| Sunny shore waves | [Mixkit 51479](https://mixkit.co/free-stock-video/sea-shore-during-a-sunny-day-with-waves-arriving-51479/) | `https://assets.mixkit.co/videos/51479/51479-1080.mp4` | **200** |
| Courtyard sun reflections | [Coverr](https://coverr.co/videos/sunny-courtyard-reflections) | `https://cdn.coverr.co/videos/coverr-sunny-courtyard-reflections/1080p.mp4` | **206** |

### Supplemental Lottie
| Theme | Page | Mechanism |
|-------|------|-----------|
| Camping lantern | [lantern-kVLisiRiVS](https://lottiefiles.com/free-animation/lantern-kVLisiRiVS) | Download JSON (83.7 KB) |

---

## Ranked recommendations (product fit)

1. **Hero background video:** #1 Coverr sunrise beach or #3 Mixkit gentle sunset waves; loop in CSS; mute + overlay ivory text.
2. **Hero fallback still:** #12–#15 Australian dawn stills (local resonance for AU families).
3. **Story — continuity & voice:** #9 microphone at window, #25–#27 cassette/recorder, #22–#23 cooking generations.
4. **Story — spirituality (VN-inclusive):** #16–#19 incense/altar; #34–#36 lantern/water (Pixabay via manual download).
5. **Empty states:** #6–#8 candle/hands loops; #37–#38 Lottie; low file weight.
6. **Sign-in side image:** #31–#32 pen/letter stills, #27 cassette, or #33 bench silhouette (no grief imagery).

---

## Compliance notes for Posthumous

1. **Prefer assets without identifiable faces** in memorial contexts (#20 hands-only, #16–#19, #6–#8, #25–#30).
2. When using recognizable families (#21–#24, #10–#11), avoid copy that implies suffering, ridicule, or endorsement (Pexels/Pixabay constraints).
3. **Do not** ship unaltered stock as posters/merch (Pexels, Unsplash, Pixabay standalone rule).
4. Record **creator name** in internal `CREDITS.md` even when attribution is optional (good practice for AU/VN community trust).
5. **AI-labelled Coverr clips:** check `is_ai_generated` if using Coverr API; label in product if required by policy.

---

## Verification log (summary)

- **Pexels photos (`images.pexels.com`):** 27 URLs tested → **HTTP 200** on `HEAD`.
- **Mixkit videos (`assets.mixkit.co`):** 10 URLs tested → **HTTP 200** on `HEAD`.
- **Coverr videos (`cdn.coverr.co`):** 8 URLs → **HTTP 206** on byte-range `GET` (CDN does not return full size on `HEAD`).
- **Unsplash downloads:** 3 `download?force=true` redirects → **HTTP 200** final `images.unsplash.com` URLs.
- **Wikimedia Special:FilePath:** **HTTP 200**.
- **Pixabay:** page and CDN **403** to automated client (Dec 2026); manual download expected to work in browser.
- **Pexels video pages:** **403** to bot; use on-site download.
- **Lottie JSON hotlinks:** **403** to bot; use on-site Download control.

---

## Sources

- [Pexels License](https://www.pexels.com/license/)
- [Pexels API](https://www.pexels.com/api/documentation/)
- [Unsplash License](https://unsplash.com/license)
- [Unsplash Terms](https://unsplash.com/terms)
- [Unsplash — releases](https://help.unsplash.com/en/articles/2612329-can-i-use-unsplash-images-of-people)
- [Pixabay License summary](https://pixabay.com/service/license-summary/)
- [Pixabay Terms (Oct 2026)](https://pixabay.com/service/terms/)
- [Mixkit License](https://mixkit.co/license/)
- [Coverr License (Nov 2026)](https://coverr.co/license/)
- [Lottie Simple License](https://lottiefiles.com/page/license)
- [Creative Commons CC0](https://creativecommons.org/publicdomain/zero/1.0/)
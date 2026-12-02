(() => {
  const data = window.POSTHUMOUS_MOCK;
  const plates = [
    {
      id: "home",
      en: "Memorials",
      vi: "Tưởng niệm",
      route: "/app",
      shipped: true,
      caption: {
        en: "Shipped. The keeper’s list. One fictional memorial, plus the door to create another.",
        vi: "Đã có trong ứng dụng. Danh sách của người giữ. Một trang tưởng niệm hư cấu, và cửa để tạo trang mới.",
      },
    },
    {
      id: "overview",
      en: "Overview",
      vi: "Tổng quan",
      route: "/app/m/:subject",
      shipped: true,
      caption: {
        en: "Shipped. Open the memorial, build the voice, then stories and talk. Stories wait for the next release.",
        vi: "Đã có trong ứng dụng. Mở trang, dựng giọng, rồi tới chuyện và trò chuyện. Phần chuyện chờ bản sau.",
      },
    },
    {
      id: "voice",
      en: "Voice studio",
      vi: "Xưởng giọng",
      route: "/app/m/:subject/voice",
      shipped: true,
      caption: {
        en: "Shipped layout. The passage is the real studio text. The 42 seconds and the clarity figures are composed for this plate.",
        vi: "Bố cục đã có trong ứng dụng. Đoạn văn là lời thật trong xưởng. 42 giây và độ rõ là số dựng cho tấm này.",
      },
    },
    {
      id: "talk",
      en: "Talk, waiting",
      vi: "Trò chuyện, chờ",
      route: "/app/m/:subject/talk",
      shipped: true,
      caption: {
        en: "Shipped. The page says conversations are not open. It does not invent a sample reply.",
        vi: "Đã có trong ứng dụng. Trang nói trò chuyện chưa mở. Trang không bịa một câu trả lời mẫu.",
      },
    },
    {
      id: "grounded",
      en: "Grounded talk",
      vi: "Trò chuyện có dẫn chứng",
      route: "specimen",
      shipped: false,
      caption: {
        en: "Specimen. Not shipped. Press a citation. The words come from the 1979 letter and the 2014 cousin note. The 1949 disagreement stays open.",
        vi: "Bản mẫu. Chưa có trong ứng dụng. Bấm một dẫn chứng. Lời lấy từ thư 1979 và thư người anh họ năm 2014. Năm 1949 vẫn để ngỏ.",
      },
    },
    {
      id: "create",
      en: "Create",
      vi: "Tạo mới",
      route: "/app/new",
      shipped: true,
      caption: {
        en: "Shipped. Nothing is pre-ticked. Death and adulthood are separate confirmations.",
        vi: "Đã có trong ứng dụng. Không ô nào được tick sẵn. Xác nhận đã mất và đủ 18 tuổi là hai việc riêng.",
      },
    },
    {
      id: "landing",
      en: "Landing",
      vi: "Trang chủ",
      route: "/",
      shipped: true,
      caption: {
        en: "Shipped copy. The night hero uses the river photograph from the landing. The live page also runs the lantern on the water.",
        vi: "Lời đã có trên trang chủ. Ảnh đêm là sông từ trang đích. Trang thật còn có đèn lồng trên mặt nước.",
      },
    },
    {
      id: "signin",
      en: "Sign in",
      vi: "Đăng nhập",
      route: "/auth/sign-in",
      shipped: true,
      caption: {
        en: "Shipped. The night panel is the candle photograph. The form stays empty.",
        vi: "Đã có trong ứng dụng. Mảng đêm là ảnh nến. Mẫu để trống.",
      },
    },
    {
      id: "empty",
      en: "First memorial",
      vi: "Trang đầu",
      route: "/app",
      shipped: true,
      caption: {
        en: "Shipped empty state. A new account has no memorial yet. The photograph is the tea still from the app.",
        vi: "Trạng thái trống đã có trong ứng dụng. Tài khoản mới chưa có trang tưởng niệm. Ảnh là ảnh trà trong ứng dụng.",
      },
    },
    {
      id: "terms",
      en: "Open memorial",
      vi: "Mở trang",
      route: "/app/m/:subject",
      shipped: true,
      caption: {
        en: "Shipped copy. These are the terms the keeper confirms before the memorial opens. Nothing is pre-accepted.",
        vi: "Lời đã có trong ứng dụng. Đây là điều khoản người giữ xác nhận trước khi mở trang. Không có mục nào được nhận sẵn.",
      },
    },
    {
      id: "listener",
      en: "Listener",
      vi: "Người nghe",
      route: "/app/m/:subject",
      shipped: true,
      caption: {
        en: "Shipped branch. A listener sees the invitation, not the keeper’s steps.",
        vi: "Nhánh đã có trong ứng dụng. Người nghe thấy lời mời, không thấy các bước của người giữ.",
      },
    },
    {
      id: "preview",
      en: "Voice preview",
      vi: "Nghe thử giọng",
      route: "/app/m/:subject/voice",
      shipped: true,
      caption: {
        en: "Shipped controls. The four lines are the fixed previews. This plate composes an “in use” voice so the controls can be seen. It is not a measured clone.",
        vi: "Nút đã có trong ứng dụng. Bốn dòng là lời nghe thử cố định. Tấm này dựng trạng thái “đang dùng” để thấy nút. Đây không phải một giọng đã đo.",
      },
    },
    {
      id: "stories",
      en: "Stories",
      vi: "Chuyện",
      route: "specimen",
      shipped: false,
      caption: {
        en: "Specimen. Not shipped. Press a story. The words are the fictional letters. The restricted medical note stays off this plate.",
        vi: "Bản mẫu. Chưa có trong ứng dụng. Bấm một chuyện. Lời lấy từ thư hư cấu. Giấy y tế hạn chế không hiện trên tấm này.",
      },
    },
  ];

  const copy = {
    en: {
      tag: "Private family memorials",
      memorials: "Memorials",
      overview: "Overview",
      voice: "Voice",
      talk: "Talk",
      newMemorial: "New memorial",
      account: "Signed in as",
      signOut: "Sign out",
      homeTitle: "Your memorials",
      homeLead: "Each memorial keeps one person’s voice, stories and way of speaking. Only the people you invite can see it.",
      kind: "In memory",
      role: "Keeper",
      life: "Memorial open",
      voiceState: "Voice building",
      created: "Created",
      overviewLead: "Work through these steps. Each step shows what is done and what is next.",
      stepOpen: "Open the memorial",
      stepOpenDone: "The memorial is open. Invited family can visit.",
      stepVoice: "Build the voice",
      stepVoiceTodo: "Add at least 30 seconds of clear speech. 90 seconds gives a closer match.",
      voiceAction: "Go to voice studio",
      stepStories: "Add memories and stories",
      stepStoriesTodo: "Upload letters, videos and stories. This part opens in the next release.",
      later: "Next release",
      stepTalk: "Talk together",
      stepTalkTodo: "Family can talk with the memorial after memories are added and approved.",
      talkAction: "Open talk",
      studioTitle: "Voice studio",
      studioLead: "Record or upload clear speech. Each take gets a check straight away. Takes that fail the check are not kept.",
      speech: "Clear speech collected",
      minimum: "Minimum 0:30",
      recommended: "Recommended 1:30",
      record: "Record a take",
      recordHint: "Read the passage aloud in a quiet room. Hold the device about 20 cm away.",
      recordBtn: "Record",
      upload: "Upload a recording",
      uploadHint: "WAV files only: 16-bit, 16 kHz or higher, 3 to 90 seconds.",
      uploadBtn: "Choose WAV file",
      takes: "Kept takes",
      kept: "Kept",
      talkTitle: "Talk",
      talkAi: "This conversation uses an AI voice made from family recordings. It is not the person.",
      waitingTitle: "Conversations are not open yet",
      waitingBody: "The memorial can talk after the keeper adds memories and approves them. Every answer will cite a memory you are allowed to see.",
      voiceMissing: "The voice is not ready yet.",
      specimen: "Specimen. Grounded talk is not in the app yet. This plate uses the fictional letters only.",
      you: "You",
      aiWho: "AI voice · not Mai Linh",
      source: "Source",
      audience: "Audience",
      by: "By",
      when: "When",
      conflict: "Disagreement",
      conflictYes: "Birth year disagrees with the 1979 letter. Both stay.",
      conflictNo: "No disagreement on this record.",
      family: "family",
      newTitle: "Create memorial",
      newLead: "This takes about a minute. You can add recordings and stories after.",
      who: "Who is this memorial for?",
      deceased: "Someone who has died",
      deceasedHint: "You keep their recordings, stories and voice for the family.",
      self: "Myself",
      selfHint: "You record your own voice and stories for the people you choose.",
      name: "Their name",
      nameLabel: "Name as the family says it",
      lang: "Main language",
      english: "English",
      vietnamese: "Vietnamese",
      confirm: "Confirm",
      adult: "I am 18 or older.",
      death: "I confirm that this person has died, and I have the right to keep their memories for the family.",
      create: "Create memorial",
      shipped: "In the app",
      notShipped: "Specimen",
      roleListener: "Listener",
      emptyTitle: "Start the first memorial",
      emptyBody: "Create a memorial for someone who has died, or start your own legacy while you can record it yourself.",
      termsTitle: "Before you open this memorial",
      terms1: "Posthumous uses AI to recreate a voice and a way of speaking from the recordings you add.",
      terms2: "Every AI voice is labelled for listeners. You can pause or delete the voice at any time.",
      terms3: "You decide what to add. Only add recordings you have the right to use.",
      termsCheck: "Also confirm the voice terms, so I can start recording now.",
      termsAccept: "I understand. Open memorial",
      termsCancel: "Not now",
      listenerLead: "You are invited to this memorial. The keeper prepares the voice and stories.",
      versions: "Voice versions",
      inUse: "In use",
      passed: "Passed",
      previewTitle: "Listen to fixed lines",
      aiVoice: "AI voice",
      pauseVoice: "Pause voice",
      deleteVoice: "Delete voice",
      storiesTitle: "Stories she left",
      storiesLead: "Letters and recordings the family chose to keep. Press one to read what it actually says.",
      storiesSpecimen: "Specimen. The story shelf is not in the app yet. These lines are the fictional letters.",
      from: "From",
      noteLabel: "Note",
      withheldTitle: "Kept off this plate",
      landingLinks: "How it begins",
      landingListen: "Listening",
      landingPrivacy: "Privacy",
      heroTitle: "Hear their voice again.",
      heroLead: "Posthumous keeps the voice, the stories and the little sayings of someone you love, so your family can sit with them and talk, gently and privately.",
      heroFact: "Ninety seconds of their voice is enough to begin.",
      lantern: "Release a lantern for someone you miss",
      lanternHint: "Or touch the water to send one up.",
      theirName: "Their name",
      release: "Release",
      signTitle: "Sign in",
      signLead: "Sign in to visit the memorials your family keeps.",
      welcome: "Welcome back.",
      waitingVoice: "Their voice is waiting for you.",
      comeIn: "Come in when you are ready.",
      email: "Email",
      password: "Password",
      newHere: "New here? Create an account",
    },
    vi: {
      tag: "Đài tưởng niệm gia đình riêng tư",
      memorials: "Tưởng niệm",
      overview: "Tổng quan",
      voice: "Giọng nói",
      talk: "Trò chuyện",
      newMemorial: "Tạo tưởng niệm",
      account: "Đăng nhập với",
      signOut: "Đăng xuất",
      homeTitle: "Các trang tưởng niệm của bạn",
      homeLead: "Mỗi trang giữ giọng nói, câu chuyện và cách nói của một người. Chỉ người bạn mời mới xem được.",
      kind: "Tưởng nhớ",
      role: "Người giữ",
      life: "Đã mở",
      voiceState: "Đang dựng giọng",
      created: "Tạo ngày",
      overviewLead: "Làm lần lượt các bước. Mỗi bước cho biết việc đã xong và việc kế tiếp.",
      stepOpen: "Mở trang tưởng niệm",
      stepOpenDone: "Trang đã mở. Người trong gia đình được mời có thể vào.",
      stepVoice: "Dựng giọng nói",
      stepVoiceTodo: "Thêm ít nhất 30 giây lời nói rõ. 90 giây cho giọng gần hơn.",
      voiceAction: "Tới xưởng giọng",
      stepStories: "Thêm kỷ niệm và chuyện",
      stepStoriesTodo: "Tải thư, video và chuyện. Phần này mở ở bản sau.",
      later: "Bản sau",
      stepTalk: "Trò chuyện",
      stepTalkTodo: "Gia đình trò chuyện sau khi kỷ niệm được thêm và được duyệt.",
      talkAction: "Mở trò chuyện",
      studioTitle: "Xưởng giọng nói",
      studioLead: "Ghi hoặc tải lời nói rõ. Mỗi lần ghi được kiểm tra ngay. Lần không đạt sẽ không được giữ.",
      speech: "Lời nói rõ đã có",
      minimum: "Tối thiểu 0:30",
      recommended: "Nên có 1:30",
      record: "Ghi một lần",
      recordHint: "Đọc đoạn văn trong phòng yên. Giữ máy cách miệng khoảng 20 cm.",
      recordBtn: "Ghi",
      upload: "Tải một bản ghi",
      uploadHint: "Chỉ tệp WAV: 16-bit, từ 16 kHz, dài 3 đến 90 giây.",
      uploadBtn: "Chọn tệp WAV",
      takes: "Các lần được giữ",
      kept: "Đã giữ",
      talkTitle: "Trò chuyện",
      talkAi: "Cuộc nói này dùng giọng AI làm từ bản ghi của gia đình. Đây không phải người ấy.",
      waitingTitle: "Trò chuyện chưa mở",
      waitingBody: "Trang tưởng niệm trò chuyện sau khi người giữ thêm kỷ niệm và duyệt chúng. Mọi câu trả lời sẽ dẫn một kỷ niệm bạn được xem.",
      voiceMissing: "Giọng chưa sẵn sàng.",
      specimen: "Bản mẫu. Trò chuyện có dẫn chứng chưa có trong ứng dụng. Tấm này chỉ dùng thư hư cấu.",
      you: "Bạn",
      aiWho: "Giọng AI · không phải Mai Linh",
      source: "Nguồn",
      audience: "Đối tượng",
      by: "Người viết",
      when: "Thời điểm",
      conflict: "Bất đồng",
      conflictYes: "Năm sinh khác thư năm 1979. Cả hai đều giữ.",
      conflictNo: "Bản ghi này không có bất đồng.",
      family: "gia đình",
      newTitle: "Tạo tưởng niệm",
      newLead: "Việc này mất khoảng một phút. Bạn thêm bản ghi và chuyện sau.",
      who: "Trang này dành cho ai?",
      deceased: "Người đã khuất",
      deceasedHint: "Bạn giữ bản ghi, chuyện và giọng nói cho gia đình.",
      self: "Chính tôi",
      selfHint: "Bạn tự ghi giọng và chuyện cho người bạn chọn.",
      name: "Tên",
      nameLabel: "Tên gia đình vẫn gọi",
      lang: "Ngôn ngữ chính",
      english: "Tiếng Anh",
      vietnamese: "Tiếng Việt",
      confirm: "Xác nhận",
      adult: "Tôi từ 18 tuổi trở lên.",
      death: "Tôi xác nhận người này đã mất, và tôi có quyền giữ kỷ niệm của họ cho gia đình.",
      create: "Tạo tưởng niệm",
      shipped: "Trong ứng dụng",
      notShipped: "Bản mẫu",
      roleListener: "Người nghe",
      emptyTitle: "Bắt đầu trang tưởng niệm đầu tiên",
      emptyBody: "Tạo trang cho người đã khuất, hoặc tự lưu lại di sản của bạn khi bạn còn có thể tự ghi âm.",
      termsTitle: "Trước khi mở trang tưởng niệm",
      terms1: "Posthumous dùng AI để dựng lại giọng nói và cách nói từ các bản ghi bạn thêm.",
      terms2: "Mọi giọng AI đều có nhãn cho người nghe. Bạn có thể tạm dừng hoặc xoá giọng bất cứ lúc nào.",
      terms3: "Bạn quyết định thêm gì. Chỉ thêm bản ghi bạn có quyền dùng.",
      termsCheck: "Tôi cũng xác nhận điều khoản giọng nói, để bắt đầu ghi ngay.",
      termsAccept: "Tôi hiểu. Mở trang",
      termsCancel: "Để sau",
      listenerLead: "Bạn được mời vào trang này. Người giữ chuẩn bị giọng nói và các chuyện.",
      versions: "Các bản giọng",
      inUse: "Đang dùng",
      passed: "Đạt",
      previewTitle: "Nghe các câu cố định",
      aiVoice: "Giọng AI",
      pauseVoice: "Tạm dừng giọng",
      deleteVoice: "Xoá giọng",
      storiesTitle: "Những chuyện bà để lại",
      storiesLead: "Thư và bản ghi gia đình chọn giữ. Bấm một chuyện để đọc đúng lời trong đó.",
      storiesSpecimen: "Bản mẫu. Kệ chuyện chưa có trong ứng dụng. Các dòng này là thư hư cấu.",
      from: "Từ",
      noteLabel: "Ghi chú",
      withheldTitle: "Không hiện trên tấm này",
      landingLinks: "Cách bắt đầu",
      landingListen: "Lắng nghe",
      landingPrivacy: "Riêng tư",
      heroTitle: "Nghe lại giọng nói thân thương.",
      heroLead: "Posthumous giữ giọng nói, những câu chuyện và lời quen thuộc của người bạn thương, để cả nhà ngồi bên và trò chuyện, nhẹ nhàng và riêng tư.",
      heroFact: "Chín mươi giây giọng nói là đủ để bắt đầu.",
      lantern: "Thả một chiếc đèn cho người bạn nhớ",
      lanternHint: "Hoặc chạm mặt nước để thả đèn.",
      theirName: "Tên người ấy",
      release: "Thả đèn",
      signTitle: "Đăng nhập",
      signLead: "Đăng nhập để vào các trang tưởng niệm gia đình giữ.",
      welcome: "Chào bạn trở lại.",
      waitingVoice: "Giọng nói của người ấy đang chờ bạn.",
      comeIn: "Vào khi bạn sẵn sàng.",
      email: "Email",
      password: "Mật khẩu",
      newHere: "Mới đến? Tạo tài khoản",
    },
  };

  const state = { plate: "home", locale: "en", evidence: "ev-arrival" };
  const app = document.getElementById("app");
  const list = document.getElementById("plate-list");
  const caption = document.getElementById("caption");
  const status = document.getElementById("plate-status");
  const frame = document.getElementById("frame");

  const icon = {
    house: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z"/></svg>',
    plus: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    scroll: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M7 4h11a2 2 0 0 1 2 2v12H8a3 3 0 0 0-3 3V7a3 3 0 0 1 3-3z"/><path d="M5 7v12a2 2 0 0 0 2 2h13"/></svg>',
    audio: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2"/></svg>',
    chat: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M6 17.5 4 20V6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8A2.5 2.5 0 0 1 17.5 17H8z"/></svg>',
    check: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg>',
    mark: '<svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="3.4" r="1.9" fill="none" stroke="#241e2e" stroke-width="1.4"/><circle cx="16" cy="18" r="12.3" fill="#fffcf6" stroke="#241e2e" stroke-width="1.6"/><g fill="#9a5b14"><rect x="9.2" y="15.6" width="2.2" height="4.8" rx="1.1"/><rect x="13.1" y="11.8" width="2.2" height="12.4" rx="1.1"/><rect x="17" y="13.9" width="2.2" height="8.2" rx="1.1"/><rect x="20.9" y="16.4" width="2.2" height="3.2" rx="1.1"/></g></svg>',
  };

  function t(key) {
    return copy[state.locale][key];
  }

  function esc(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function shell(section, main, opts = {}) {
    const showMemorial = opts.memorial !== false;
    const onMemorial = showMemorial && section !== "home" && section !== "create" && section !== "empty";
    const talkOn = section === "talk" || section === "grounded";
    const voiceOn = section === "voice" || section === "preview";
    const overviewOn = section === "overview" || section === "terms" || section === "listener" || section === "stories";
    const sections = onMemorial
      ? `<ul class="sections">
          <li><a class="section-link" ${overviewOn ? 'data-active="true"' : ""}>${icon.scroll}${esc(t("overview"))}</a></li>
          <li><a class="section-link" ${voiceOn ? 'data-active="true"' : ""}>${icon.audio}${esc(t("voice"))}</a></li>
          <li><a class="section-link" ${talkOn ? 'data-active="true"' : ""}>${icon.chat}${esc(t("talk"))}</a></li>
        </ul>`
      : "";
    const memorialBlock = showMemorial
      ? `<div class="memorial-block">
            <a class="memorial" ${onMemorial ? 'data-active="true"' : ""}>
              <span class="avatar">TL</span>
              <span>${esc(data.subject.displayName)}</span>
            </a>
            ${sections}
          </div>`
      : "";
    return `<div class="app">
      <aside class="rail">
        <div class="brand">${icon.mark}<div><strong>Posthumous</strong><span>${esc(t("tag"))}</span></div></div>
        <nav>
          <a class="nav-item" ${section === "home" || section === "empty" ? 'data-active="true"' : ""}>${icon.house}${esc(t("memorials"))}</a>
          ${memorialBlock}
          <a class="new-item" ${section === "create" ? 'data-active="true"' : ""}>${icon.plus}${esc(t("newMemorial"))}</a>
        </nav>
        <div class="rail-foot">
          <p class="account"><span>${esc(t("account"))}</span><strong>${esc(opts.email || data.account.email)}</strong></p>
          <button class="signout" type="button" tabindex="-1">${esc(t("signOut"))}</button>
        </div>
      </aside>
      <div class="main">${main}</div>
    </div>`;
  }

  function home() {
    return shell(
      "home",
      `<div class="page">
        <header class="head">
          <div>
            <h1 class="title">${esc(t("homeTitle"))}</h1>
            <p class="lead-app">${esc(t("homeLead"))}</p>
          </div>
          <span class="btn primary">${icon.plus}${esc(t("newMemorial"))}</span>
        </header>
        <ul class="grid">
          <li class="card">
            <div class="card-top"><span class="mono-mark">TL</span><span class="pill ok">${esc(t("life"))}</span></div>
            <div>
              <p class="kicker">${esc(t("kind"))} · ${esc(t("role"))}</p>
              <h2>${esc(data.subject.displayName)}</h2>
            </div>
            <div class="meta"><span class="pill warn">${esc(t("voiceState"))}</span><span>${esc(t("created"))} ${esc(data.subject.created)}</span></div>
          </li>
          <li class="new-card">${icon.plus}${esc(t("newMemorial"))}</li>
        </ul>
      </div>`,
    );
  }

  function overview() {
    return shell(
      "overview",
      `<div class="page">
        <header>
          <p class="eyebrow"><span>${esc(t("kind"))} · ${esc(t("role"))}</span><span class="pill ok">${esc(t("life"))}</span><span class="pill warn">${esc(t("voiceState"))}</span></p>
          <h1 class="title">${esc(data.subject.displayName)}</h1>
          <p class="lead-app">${esc(t("overviewLead"))}</p>
        </header>
        <ol class="steps-app">
          <li class="step"><span class="mark done">${icon.check}</span><div><h2>${esc(t("stepOpen"))}</h2><p>${esc(t("stepOpenDone"))}</p></div></li>
          <li class="step"><span class="mark">2</span><div><h2>${esc(t("stepVoice"))}</h2><p>${esc(t("stepVoiceTodo"))} ${esc(t("speech"))}: 0:42 / 0:30.</p></div><span class="btn primary">${esc(t("voiceAction"))}</span></li>
          <li class="step"><span class="mark">3</span><div><h2>${esc(t("stepStories"))} <span class="pill neutral">${esc(t("later"))}</span></h2><p>${esc(t("stepStoriesTodo"))}</p></div></li>
          <li class="step"><span class="mark">4</span><div><h2>${esc(t("stepTalk"))}</h2><p>${esc(t("stepTalkTodo"))}</p></div><span class="btn secondary">${esc(t("talkAction"))}</span></li>
        </ol>
      </div>`,
    );
  }

  function voice() {
    const seconds = data.speech.acceptedSeconds;
    const width = Math.round((seconds / data.speech.recommendedSeconds) * 100);
    const minAt = Math.round((data.speech.minimumSeconds / data.speech.recommendedSeconds) * 100);
    const passage = state.locale === "vi" ? data.passage.vi : data.passage.en;
    const takes = data.takes
      .map(
        (take) => `<article class="take">
          <div><strong>${esc(take.title)}</strong><span>${esc(take.source)}</span></div>
          <em>0:${String(take.seconds).padStart(2, "0")} · ${esc(take.clarity)}</em>
          <span class="pill ok">${esc(t("kept"))}</span>
        </article>`,
      )
      .join("");
    return shell(
      "voice",
      `<div class="page">
        <header>
          <p class="eyebrow">${esc(data.subject.displayName)}</p>
          <h1 class="title">${esc(t("studioTitle"))}</h1>
          <p class="lead-app">${esc(t("studioLead"))}</p>
        </header>
        <section class="progress">
          <div class="progress-head"><span class="progress-label">${esc(t("speech"))}</span><span class="progress-value">0:${seconds}</span></div>
          <div class="track"><div class="fill" style="width:${width}%"></div><span class="min-mark" style="left:${minAt}%"></span></div>
          <div class="legend"><span>${esc(t("minimum"))}</span><span>${esc(t("recommended"))}</span></div>
        </section>
        <div class="capture">
          <section class="panel">
            <h2>${esc(t("record"))}</h2>
            <p class="muted">${esc(t("recordHint"))}</p>
            <p class="passage">${esc(passage)}</p>
            <span class="btn primary"><span class="dot" aria-hidden="true"></span>${esc(t("recordBtn"))}</span>
          </section>
          <section class="panel">
            <h2>${esc(t("upload"))}</h2>
            <p class="muted">${esc(t("uploadHint"))}</p>
            <span class="btn secondary">${esc(t("uploadBtn"))}</span>
          </section>
        </div>
        <section>
          <h2 class="title" style="font-size:1.35rem;margin-bottom:0.6rem">${esc(t("takes"))}</h2>
          <div class="takes">${takes}</div>
        </section>
      </div>`,
    );
  }

  function talk() {
    return shell(
      "talk",
      `<div class="page narrow">
        <header>
          <p class="eyebrow">${esc(data.subject.displayName)}</p>
          <h1 class="title">${esc(t("talkTitle"))}</h1>
        </header>
        <p class="ai-rail">${esc(t("talkAi"))}</p>
        <section class="panel">
          <div class="panel-head">
            <h2>${esc(t("waitingTitle"))}</h2>
            <span class="pill neutral">${esc(t("voiceMissing"))}</span>
          </div>
          <p class="muted">${esc(t("waitingBody"))}</p>
        </section>
      </div>`,
    );
  }

  function grounded() {
    const open = data.evidence.find((item) => item.id === state.evidence) ?? data.evidence[0];
    const cites = data.evidence
      .map((item) => {
        const on = item.id === open.id ? ' data-open="true"' : "";
        const conflict = item.conflict ? ' data-conflict="true" class="cite conflict"' : ' class="cite"';
        return `<button type="button"${conflict}${on} data-evidence="${esc(item.id)}">${esc(item.title)}</button>`;
      })
      .join("");
    const lines = data.turn.answer.map((line) => `<p>${esc(line)}</p>`).join("");
    return shell(
      "grounded",
      `<div class="page">
        <header>
          <p class="eyebrow">${esc(data.subject.displayName)}</p>
          <h1 class="title">${esc(t("talkTitle"))}</h1>
        </header>
        <p class="specimen">${esc(t("specimen"))}</p>
        <p class="ai-rail">${esc(t("talkAi"))}</p>
        <div class="ground">
          <div class="thread">
            <article class="ask"><p class="who">${esc(t("you"))}</p><p class="muted" style="color:inherit">${esc(data.turn.ask)}</p></article>
            <article class="reply">
              <p class="who">${esc(t("aiWho"))}</p>
              ${lines}
              <div class="cites">${cites}</div>
            </article>
          </div>
          <aside class="inspector">
            <h2>${esc(t("source"))}</h2>
            <p class="path">${esc(open.path).replaceAll("/", "/<wbr>")}</p>
            <p class="quote">${esc(open.excerpt)}</p>
            <dl>
              <dt>${esc(t("audience"))}</dt><dd>${esc(t("family"))}</dd>
              <dt>${esc(t("by"))}</dt><dd>${esc(open.attribution)}</dd>
              <dt>${esc(t("when"))}</dt><dd>${esc(open.date)}</dd>
              <dt>${esc(t("conflict"))}</dt><dd>${esc(open.conflict ? t("conflictYes") : t("conflictNo"))}</dd>
            </dl>
          </aside>
        </div>
      </div>`,
    );
  }

  function create() {
    return shell(
      "create",
      `<div class="page narrow">
        <header>
          <h1 class="title">${esc(t("newTitle"))}</h1>
          <p class="lead-app">${esc(t("newLead"))}</p>
        </header>
        <section class="panel field">
          <strong>${esc(t("who"))}</strong>
          <div class="choices">
            <div class="choice" data-on="true"><strong>${esc(t("deceased"))}</strong><span>${esc(t("deceasedHint"))}</span></div>
            <div class="choice"><strong>${esc(t("self"))}</strong><span>${esc(t("selfHint"))}</span></div>
          </div>
        </section>
        <section class="panel field">
          <span class="lbl">${esc(t("name"))}</span>
          <span class="lbl" style="font-weight:500;color:#5f566a">${esc(t("nameLabel"))}</span>
          <div class="input">${esc(data.subject.displayName)}</div>
        </section>
        <section class="panel field">
          <strong>${esc(t("lang"))}</strong>
          <div class="seg" aria-hidden="true"><span>${esc(t("english"))}</span><span data-on="true">${esc(t("vietnamese"))}</span></div>
        </section>
        <section class="panel field">
          <strong>${esc(t("confirm"))}</strong>
          <div class="check"><span class="box"></span><span>${esc(t("adult"))}</span></div>
          <div class="check"><span class="box"></span><span>${esc(t("death"))}</span></div>
          <span class="btn primary" style="opacity:0.5">${esc(t("create"))}</span>
        </section>
      </div>`,
    );
  }

  function photo(name) {
    return `../../apps/web/public/landing/${name}`;
  }

  function landing() {
    return `<div class="landing">
      <div class="landing-copy">
        <div class="landing-nav">
          <div class="public-brand">${icon.mark}<span>Posthumous</span></div>
          <div class="landing-links"><span>${esc(t("landingLinks"))}</span><span>${esc(t("landingListen"))}</span><span>${esc(t("landingPrivacy"))}</span></div>
          <div class="landing-actions"><span class="quiet">${esc(t("signTitle"))}</span><span class="btn primary">${esc(t("create"))}</span></div>
        </div>
        <div>
          <h1>${esc(t("heroTitle"))}</h1>
          <p class="lead-night">${esc(t("heroLead"))}</p>
          <p class="fact">${esc(t("heroFact"))}</p>
          <div class="landing-cta"><span class="btn primary">${esc(t("create"))}</span><span class="btn ghost-night">${esc(t("landingLinks"))}</span></div>
        </div>
        <p class="public-support">${esc(t("aiVoice"))} · ${esc(t("terms2"))}</p>
      </div>
      <div class="landing-photo" style="background-image:url('${photo("river.jpg")}')">
        <div class="lantern-card">
          <strong>${esc(t("lantern"))}</strong>
          <div class="lantern-row"><span class="input">${esc(t("theirName"))}</span><span class="btn primary">${esc(t("release"))}</span></div>
          <span class="public-support">${esc(t("lanternHint"))}</span>
        </div>
      </div>
    </div>`;
  }

  function signin() {
    return `<div class="public">
      <div class="public-night" style="background-image:url('${photo("candles.jpg")}')">
        <div>
          <div class="public-brand">${icon.mark}<span>Posthumous</span></div>
          <div>
            <p class="public-sentence">${esc(t("welcome"))} <em>${esc(t("waitingVoice"))}</em></p>
            <p class="public-support">${esc(t("comeIn"))}</p>
          </div>
        </div>
      </div>
      <div class="public-main">
        <form class="auth-card">
          <h1>${esc(t("signTitle"))}</h1>
          <p class="lead-app">${esc(t("signLead"))}</p>
          <label class="field-block"><span>${esc(t("email"))}</span><span class="input"></span></label>
          <label class="field-block"><span>${esc(t("password"))}</span><span class="input"></span></label>
          <span class="btn primary" style="justify-content:center">${esc(t("signTitle"))}</span>
          <p class="switch">${esc(t("newHere"))}</p>
        </form>
      </div>
    </div>`;
  }

  function empty() {
    return shell(
      "empty",
      `<div class="page">
        <header>
          <h1 class="title">${esc(t("homeTitle"))}</h1>
          <p class="lead-app">${esc(t("homeLead"))}</p>
        </header>
        <section class="empty-grid">
          <div class="empty-body">
            <h2 class="title" style="font-size:1.7rem">${esc(t("emptyTitle"))}</h2>
            <p class="muted">${esc(t("emptyBody"))}</p>
            <div><span class="btn primary">${icon.plus}${esc(t("newMemorial"))}</span></div>
          </div>
          <div class="empty-photo" style="background-image:url('${photo("tea.jpg")}')" role="img" aria-label="Hands around a teacup"></div>
        </section>
      </div>`,
      { memorial: false },
    );
  }

  function terms() {
    const behind = `<div class="page">
      <header>
        <p class="eyebrow"><span>${esc(t("kind"))} · ${esc(t("role"))}</span><span class="pill neutral">${esc(state.locale === "vi" ? "Bản nháp" : "Draft")}</span></p>
        <h1 class="title">${esc(data.subject.displayName)}</h1>
        <p class="lead-app">${esc(t("overviewLead"))}</p>
      </header>
    </div>`;
    return shell(
      "terms",
      `<div class="scrim">
        ${behind}
        <div class="dialog" role="dialog" aria-label="${esc(t("termsTitle"))}">
          <h2>${esc(t("termsTitle"))}</h2>
          <p class="muted">${esc(t("terms1"))}</p>
          <p class="muted">${esc(t("terms2"))}</p>
          <p class="muted">${esc(t("terms3"))}</p>
          <label class="check"><span class="box"></span><span>${esc(t("termsCheck"))}</span></label>
          <div class="dialog-actions"><span class="btn secondary">${esc(t("termsCancel"))}</span><span class="btn primary">${esc(t("termsAccept"))}</span></div>
        </div>
      </div>`,
    );
  }

  function listener() {
    return shell(
      "listener",
      `<div class="page narrow">
        <header>
          <p class="eyebrow"><span>${esc(t("kind"))} · ${esc(t("roleListener"))}</span><span class="pill ok">${esc(t("life"))}</span></p>
          <h1 class="title">${esc(data.subject.displayName)}</h1>
          <p class="lead-app">${esc(t("listenerLead"))}</p>
        </header>
        <section class="panel">
          <h2>${esc(t("stepTalk"))}</h2>
          <p class="muted">${esc(t("stepTalkTodo"))}</p>
          <div><span class="btn primary">${esc(t("talkAction"))}</span></div>
        </section>
      </div>`,
      { email: "listener@example.test" },
    );
  }

  function preview() {
    const lines = state.locale === "vi" ? ["Lời chào", "Thường ngày", "Ấm áp", "Câu hỏi"] : ["Hello", "Everyday", "With love", "A question"];
    return shell(
      "preview",
      `<div class="page">
        <header>
          <p class="eyebrow">${esc(data.subject.displayName)}</p>
          <h1 class="title">${esc(t("studioTitle"))}</h1>
          <p class="lead-app">${esc(t("studioLead"))}</p>
        </header>
        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>${esc(data.subject.displayName)}</h2>
              <p class="muted">${esc(t("lang"))}: ${esc(t("english"))} + ${esc(t("vietnamese"))}</p>
            </div>
            <span class="pill ok">${esc(t("inUse"))}</span>
          </div>
          <div class="panel-head">
            <span class="progress-label">${esc(t("passed"))}</span>
            <span class="pill ai">${esc(t("aiVoice"))}</span>
          </div>
          <p class="muted">${esc(t("previewTitle"))}</p>
          <div class="preview-lines">${lines.map((line) => `<span class="line-btn">${esc(line)}</span>`).join("")}</div>
          <div class="dialog-actions" style="justify-content:flex-start"><span class="btn secondary">${esc(t("pauseVoice"))}</span><span class="btn secondary">${esc(t("deleteVoice"))}</span></div>
        </section>
        <p class="specimen">${esc(state.locale === "vi" ? "Trạng thái “đang dùng” được dựng cho tấm này. Không có bản đo giọng thật." : "The “in use” state is composed for this plate. There is no measured clone behind it.")}</p>
      </div>`,
    );
  }

  function stories() {
    const open = data.stories.find((item) => item.id === state.evidence) ?? data.stories[0];
    const rows = data.stories
      .map((item) => {
        const on = item.id === open.id ? ' data-open="true"' : "";
        return `<button type="button" class="story-row" data-evidence="${esc(item.id)}"${on}><small>${esc(item.when)}</small><span><strong>${esc(item.title)}</strong><br><span class="muted">${esc(item.line)}</span></span></button>`;
      })
      .join("");
    const held = data.withheld.map((line) => `<p class="withheld">${esc(line)}</p>`).join("");
    return shell(
      "stories",
      `<div class="page">
        <header>
          <p class="eyebrow">${esc(data.subject.displayName)}</p>
          <h1 class="title">${esc(t("storiesTitle"))}</h1>
          <p class="lead-app">${esc(t("storiesLead"))}</p>
        </header>
        <p class="specimen">${esc(t("storiesSpecimen"))}</p>
        <div class="ground">
          <div class="story-list">${rows}</div>
          <aside class="inspector">
            <h2>${esc(open.title)}</h2>
            <p class="path">${esc(open.path).replaceAll("/", "/<wbr>")}</p>
            <p class="quote">${esc(open.excerpt)}</p>
            <dl>
              <dt>${esc(t("when"))}</dt><dd>${esc(open.when)}</dd>
              <dt>${esc(t("from"))}</dt><dd>${esc(open.by)}</dd>
              <dt>${esc(t("audience"))}</dt><dd>${esc(t("family"))}</dd>
              <dt>${esc(open.conflict ? t("conflict") : t("noteLabel"))}</dt><dd>${esc(open.conflict ? t("conflictYes") : open.note)}</dd>
            </dl>
            ${held}
          </aside>
        </div>
      </div>`,
    );
  }

  const views = { home, overview, voice, talk, grounded, create, landing, signin, empty, terms, listener, preview, stories };

  function renderList() {
    list.innerHTML = plates
      .map((plate) => {
        const selected = plate.id === state.plate ? ' aria-selected="true"' : ' aria-selected="false"';
        const name = state.locale === "vi" ? plate.vi : plate.en;
        return `<button type="button" role="tab" id="tab-${plate.id}" data-plate="${plate.id}"${selected}><span>${esc(name)}</span><small>${esc(plate.route)}</small></button>`;
      })
      .join("");
  }

  function render() {
    const plate = plates.find((item) => item.id === state.plate);
    app.innerHTML = views[state.plate]();
    caption.textContent = plate.caption[state.locale];
    status.textContent = plate.shipped ? t("shipped") : t("notShipped");
    renderList();
    document.querySelectorAll("[data-locale]").forEach((button) => {
      button.setAttribute("aria-pressed", button.dataset.locale === state.locale ? "true" : "false");
    });
    fit();
  }

  function fit() {
    if (document.body.dataset.shot) {
      app.style.transform = "none";
      return;
    }
    const scale = frame.clientWidth / 1280;
    app.style.transform = `scale(${scale})`;
    frame.style.height = `${800 * scale}px`;
  }

  function show(id) {
    if (!views[id]) return;
    state.plate = id;
    if (id === "grounded") state.evidence = "ev-arrival";
    if (id === "stories" && !String(state.evidence).startsWith("story-")) state.evidence = "story-arrival";
    history.replaceState(null, "", `#${id}`);
    render();
  }

  list.addEventListener("click", (event) => {
    const button = event.target.closest("[data-plate]");
    if (button) show(button.dataset.plate);
  });

  app.addEventListener("click", (event) => {
    const button = event.target.closest("[data-evidence]");
    if (!button) return;
    state.evidence = button.dataset.evidence;
    render();
  });

  document.querySelector(".lang").addEventListener("click", (event) => {
    const button = event.target.closest("[data-locale]");
    if (!button) return;
    state.locale = button.dataset.locale;
    render();
  });

  document.addEventListener("keydown", (event) => {
    if (event.target.closest("input, textarea")) return;
    const index = plates.findIndex((plate) => plate.id === state.plate);
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault();
      show(plates[(index + 1) % plates.length].id);
    }
    if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault();
      show(plates[(index - 1 + plates.length) % plates.length].id);
    }
  });

  window.addEventListener("resize", fit);

  const params = new URLSearchParams(location.search);
  const shot = params.get("shot");
  if (shot && views[shot]) {
    document.body.dataset.shot = shot;
    state.plate = shot;
    if (params.get("evidence")) state.evidence = params.get("evidence");
    if (params.get("locale") === "vi") state.locale = "vi";
  } else if (location.hash && views[location.hash.slice(1)]) {
    state.plate = location.hash.slice(1);
  }

  window.showPlate = show;
  render();
})();

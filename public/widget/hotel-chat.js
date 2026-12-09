/**
 * Hotel Tech — Embeddable AI Chat Widget
 * Drop-in chat widget with voice support for hotel websites.
 *
 * Configuration arrives one of two ways, checked in this order:
 *
 *   1. window.HotelChat = { key, api }, set before this script loads. This is
 *      what the admin panel's pasted embed code does, and it is what every
 *      customer site on someone else's domain uses. It always wins.
 *   2. data-widget-key on this script's own tag, e.g.
 *      <script src="/w/chat.js" data-widget-key="..." defer></script>
 *      The API base is then derived as /api/v1/widget/{key}, relative to the
 *      page. This exists for our own landing pages, whose CSP is
 *      script-src 'self' with no unsafe-inline and no script nonce: there is
 *      no inline script available on those pages to set window.HotelChat in,
 *      and a cross-origin API base would be refused by connect-src 'self'.
 *
 * If you are debugging a live site and the widget never appears, check which
 * of the two it is using before anything else — a page carrying the data
 * attribute AND a stale window.HotelChat will silently use the latter.
 */
(function () {
  'use strict';

  var cfg = window.HotelChat || {};
  // Same-origin embeds - the landing-page templates - cannot set
  // window.HotelChat. Their CSP is script-src 'self' with no unsafe-inline and
  // no nonce for scripts, so there is no inline script available to assign it
  // in, and the admin panel's pasted embed code (which is exactly such an
  // inline script, pointing at the admin origin) is blocked there twice over.
  // They configure the widget from a data attribute on this script tag
  // instead, and the API base is derived as a root-relative path, which is
  // same-origin by construction rather than by configuration. window.HotelChat
  // still wins where it is set, so every existing customer embed is unaffected.
  var styleNonce = '';
  if (document.currentScript) {
    // Pages that ship a strict style-src (our landing template: 'self' plus a
    // per-request nonce, no unsafe-inline) block this widget's entire injected
    // stylesheet, and a widget with no CSS paints its raw DOM into the page --
    // a full-width avatar, an unstyled SVG, loose text. That is what a real
    // tenant page showed. Such a page hands us its nonce here; we stamp the
    // <style> with it and skip the external font, which no nonce can rescue
    // because its host is not in the page's style-src at all. Absent the
    // attribute nothing changes, so every existing customer embed is untouched.
    styleNonce = document.currentScript.getAttribute('data-style-nonce') || '';
  }
  if (!cfg.key && document.currentScript) {
    var embedKey = document.currentScript.getAttribute('data-widget-key');
    if (embedKey) cfg = { key: embedKey, api: '/api/v1/widget/' + embedKey };
  }
  if (!cfg.key || !cfg.api) { console.warn('HotelChat: missing key or api'); return; }

  var API = cfg.api;
  // BEGIN confirmed-lead analytics
  var reportedLeadReceipts = {};
  function reportConfirmedLead(data) {
    // Academy's advertising choice is independent of the Google consent gate below.
    // The adapter owns consent and receipt deduplication; forward no visitor fields.
    var receipt = data && data.lead_receipt;
    if (['hexa-academy.co.uk', 'hexa-academy.lv'].indexOf(location.hostname) !== -1
        && typeof receipt === 'string' && /^[a-f0-9]{64}$/.test(receipt)) {
      try {
        var ads = window.academyOpenAiAds;
        if (ads && typeof ads.lead === 'function') ads.lead(receipt, 'chat');
      } catch (_) { /* Advertising failures must not interrupt the existing receipt flow. */ }
    }
    reportWidgetAnalytics('generate_lead', data);
  }
  function reportWidgetAnalytics(event, data) {
    if (event !== 'contact_click' && event !== 'generate_lead') return;
    var receipt = data && data.lead_receipt;
    if (event === 'generate_lead' && (typeof receipt !== 'string' || !/^[a-f0-9]{64}$/.test(receipt))) return;
    // These Astro sites own their destination, consent and receipt deduplication.
    // Forward only the event contract, never customer fields or a second GA hit.
    var fds = window.fdsAnalytics;
    if (['fdscards.it', 'fdscards.com', 'fdscards.de', 'fdscards.ee'].indexOf(location.hostname) !== -1
        && fds && typeof fds.chatEvent === 'function') {
      fds.chatEvent(event, receipt);
      return;
    }
    var ownHosts = ['fds-cards.co.uk', 'fdscards.de', 'fdscards.fr', 'fdscards.es', 'fdscards.lv', 'fdscards.ee',
      'hexa-academy.co.uk', 'hexa-academy.lv', 'hexa-tech.uk', 'beauty-tech.uk', 'hotel-tech.ai',
      'gym.hexa-tech.uk', 'med.hexa-tech.uk', 'hospitality.hexa-tech.uk'];
    if (ownHosts.indexOf(location.hostname) === -1) return;
    var academy = window.academyAnalytics;
    var hexa = window.hexaAnalytics;
    var yoo = window.yootheme && window.yootheme.consent;
    var allowed = academy ? academy.isAllowed() : hexa ? hexa.isAllowed()
      : yoo && typeof yoo.hasConsent === 'function' && yoo.hasConsent('statistics.google_analytics');
    if (!allowed || typeof window.gtag !== 'function') return;
    var tag = document.querySelector('script[data-measurement][data-host="' + location.hostname + '"]');
    var destination = tag && tag.dataset.measurement;
    if (!/^G-[A-Z0-9]+$/.test(destination || '')) return;
    if (event === 'generate_lead') {
      var storageKey = 'hexatech.confirmed-chat-leads.' + destination;
      var seen = [];
      try { seen = JSON.parse(sessionStorage.getItem(storageKey) || '[]'); } catch (_) {}
      if (!Array.isArray(seen)) seen = [];
      if (reportedLeadReceipts[receipt] || seen.indexOf(receipt) !== -1) return;
      reportedLeadReceipts[receipt] = true;
      try { sessionStorage.setItem(storageKey, JSON.stringify(seen.concat([receipt]).slice(-100))); } catch (_) {}
    }
    var safeLocation = new URL(location.origin + location.pathname);
    var original = new URL(location.href);
    ['source', 'medium', 'campaign', 'id', 'content', 'term'].forEach(function (name) {
      var code = original.searchParams.get('utm_' + name) || (name === 'id' ? original.searchParams.get('campaign_id') : '');
      if (code && /^[a-zA-Z0-9_-]{1,100}$/.test(code)) safeLocation.searchParams.set('utm_' + name, code);
    });
    var parameters = {send_to: destination, method: 'chat',
      page_location: safeLocation.href, page_referrer: ''};
    if (event === 'generate_lead') { parameters.form_type = 'chat'; parameters.event_id = receipt; }
    // Academy wraps gtag for its form hooks. Its consent gate has already been
    // checked above, so use the existing Google queue for this verified receipt.
    if (academy) {
      if (!window.dataLayer) return;
      (function () { window.dataLayer.push(arguments); })('event', event, parameters);
    } else window.gtag('event', event, parameters);
  }
  // END confirmed-lead analytics
  // BEGIN consented campaign journey
  var marketingStorageKey = 'hexatech.chat-journey.v1.' + (cfg.key || 'default');
  var ownedMarketingHosts = ['fds-cards.co.uk', 'fdscards.de', 'fdscards.fr', 'fdscards.es', 'fdscards.lv', 'fdscards.ee',
    'hexa-academy.co.uk', 'hexa-academy.lv', 'hexa-tech.uk', 'beauty-tech.uk', 'hotel-tech.ai',
    'gym.hexa-tech.uk', 'med.hexa-tech.uk', 'hospitality.hexa-tech.uk'];
  function marketingAllowed() {
    if (['fdscards.it', 'fdscards.com'].indexOf(location.hostname) !== -1) {
      try { return !!(window.fdsAnalytics && window.fdsAnalytics.isAllowed()); } catch (_) { return false; }
    }
    if (ownedMarketingHosts.indexOf(location.hostname.replace(/^www\./, '')) === -1) return false;
    try {
      if (window.academyAnalytics) return window.academyAnalytics.isAllowed() === true;
      if (window.hexaAnalytics) return window.hexaAnalytics.isAllowed() === true;
      var consent = window.yootheme && window.yootheme.consent;
      return !!(consent && typeof consent.hasConsent === 'function' && consent.hasConsent('statistics.google_analytics'));
    } catch (_) { return false; }
  }
  function currentMarketingTouch() {
    var url = new URL(location.href), q = url.searchParams;
    var source = (q.get('utm_source') || '').toLowerCase(), medium = (q.get('utm_medium') || '').toLowerCase();
    var paid = ['cpc', 'ppc', 'paid', 'paid_social', 'paidsocial', 'paid_search', 'display', 'cpm'].indexOf(medium) !== -1;
    var channel = 'unknown', evidence = 'referrer';
    if (q.has('gclid') || q.has('wbraid') || q.has('gbraid')) { channel = 'google'; evidence = 'google_click'; }
    else if (paid && ['google', 'googleads', 'adwords'].indexOf(source) !== -1) channel = 'google';
    else if (paid && ['facebook', 'fb', 'instagram', 'ig', 'meta'].indexOf(source) !== -1) channel = 'meta';
    else if (paid && ['chatgpt', 'openai', 'chatgpt.com'].indexOf(source) !== -1) channel = 'chatgpt';
    else if (medium === 'email') channel = 'email';
    else if (medium === 'organic') channel = 'organic';
    else if (['facebook', 'fb', 'instagram', 'ig', 'meta', 'linkedin', 'tiktok'].indexOf(source) !== -1 || q.has('fbclid')) channel = 'social';
    else if (source) channel = 'other';
    if (source && evidence !== 'google_click') evidence = 'utm';
    if (channel === 'unknown') {
      var host = '';
      try { host = new URL(document.referrer).hostname.toLowerCase().replace(/^www\./, ''); } catch (_) {}
      if (ownedMarketingHosts.indexOf(host) !== -1) channel = 'internal';
      else if (/^(www\.)?(google\.[a-z.]+|bing\.com|search\.yahoo\.com|duckduckgo\.com|search\.brave\.com)$/.test(host)) channel = 'organic';
      else if (/(^|\.)(facebook\.com|instagram\.com|linkedin\.com|tiktok\.com|t\.co|x\.com)$/.test(host)) channel = 'social';
      else if (host) channel = 'referral';
    }
    var campaign = q.get('utm_id') || q.get('campaign_id');
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(campaign || '')) campaign = null;
    return Object.assign({channel: channel, campaign_id: campaign, observed_at: new Date().toISOString(), evidence: evidence},
      marketingAdFields({channel:channel,ad_id:q.get('ad_id') || q.get('utm_content'),ad_group_id:q.get('ad_group_id') || (channel !== 'google' ? q.get('utm_term') : null)}));
  }
  function marketingAdId(value, channel, group) {
    if (typeof value !== 'string' || value.length > 100 || ['google','meta','chatgpt'].indexOf(channel) === -1) return null;
    if (/^[0-9]{1,30}$/.test(value) || /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)) return value;
    return channel === 'chatgpt' && (group ? /^adgrp_[a-f0-9]{32}$/i : /^ad_[a-f0-9]{32}$/i).test(value) ? value : null;
  }
  function marketingAdFields(touch) {
    var fields = {}, ad = marketingAdId(touch.ad_id,touch.channel), group = marketingAdId(touch.ad_group_id,touch.channel,true);
    if (ad !== null) fields.ad_id = ad;
    if (group !== null) fields.ad_group_id = group;
    return fields;
  }
  function marketingPayload() {
    // Reuse the landing's consented journey so opening chat is not a new source.
    // The adapter clears its own storage immediately when consent is withdrawn.
    if (['fdscards.it', 'fdscards.com'].indexOf(location.hostname) !== -1) {
      try {
        if (marketingAllowed() && typeof window.fdsAnalytics.journey === 'function') {
          return {analytics_consent: true, attribution: window.fdsAnalytics.journey()};
        }
      } catch (_) { /* Chat remains available when measurement is unavailable. */ }
      return {analytics_consent: false};
    }
    if (!marketingAllowed()) {
      try { localStorage.removeItem(marketingStorageKey); } catch (_) {}
      return {analytics_consent: false};
    }
    var history = {version: 1, touches: [], truncated: false};
    try {
      var previous = JSON.parse(localStorage.getItem(marketingStorageKey) || 'null');
      if (previous && previous.version === 1 && Array.isArray(previous.touches)) history = previous;
    } catch (_) {}
    var oldest = Date.now() - 30 * 86400000;
    history = {version: 1, truncated: history.truncated === true, touches: history.touches.filter(function (t) {
      return t && ['google', 'meta', 'chatgpt', 'organic', 'social', 'direct', 'referral', 'email', 'other', 'internal', 'unknown'].indexOf(t.channel) !== -1
        && ['utm', 'google_click', 'referrer', 'handoff'].indexOf(t.evidence) !== -1
        && Date.parse(t.observed_at) >= oldest && Date.parse(t.observed_at) <= Date.now();
    }).map(function (t) { return Object.assign({channel: t.channel, campaign_id: /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(t.campaign_id || '') ? t.campaign_id : null,
      observed_at: new Date(t.observed_at).toISOString(), evidence: t.evidence},marketingAdFields(t)); })};
    var touch = currentMarketingTouch(), last = history.touches[history.touches.length - 1];
    var navigation = (touch.channel === 'internal' || touch.channel === 'unknown') && last;
    var duplicate = last && last.channel === touch.channel && last.campaign_id === touch.campaign_id && last.ad_id === touch.ad_id && last.ad_group_id === touch.ad_group_id && Date.now() - Date.parse(last.observed_at) < 1800000;
    if (!navigation && !duplicate) history.touches.push(touch);
    if (history.touches.length > 12) {
      history.touches = [history.touches[0]].concat(history.touches.slice(-11)); history.truncated = true;
    }
    try { localStorage.setItem(marketingStorageKey, JSON.stringify(history)); } catch (_) {}
    return {analytics_consent: true, attribution: history};
  }
  // Capture the landing touch before somebody navigates to the page where they open chat.
  marketingPayload();
  // END consented campaign journey
  // Restore prior session so a page refresh / re-open rehydrates the chat
  // history instead of showing a blank panel. Keyed by widget api so two
  // widgets on one domain don't stomp on each other.
  var STORAGE_KEY = 'htchat_session_' + (cfg.key || 'default');
  var sessionId = null;
  try {
    var stored = localStorage.getItem(STORAGE_KEY);
    if (stored) sessionId = stored;
  } catch (e) {}
  var messages = [];
  var widgetConfig = null;
  // Tracks the highest chat_messages.id we've already rendered, so the poll
  // endpoint only sends us new agent/system replies. Lives across the panel
  // open/close lifecycle so reopening doesn't replay everything.
  var lastMessageId = 0;
  // Set of chat_messages.id values we already rendered from sendMessage() inline
  // response, so the poll doesn't duplicate them.
  var renderedAiIds = {};
  var pollTimer = null;
  var POLL_INTERVAL_MS = 3500;
  var activeAgent = null; // {name, avatar} when a human takes over
  var agentTyping = false;
  var lastTypingPingAt = 0;
  var ratingPrompted = false;
  var ratingSubmitted = false;
  // Localized fallback strings for widget chrome. The admin can still override
  // every label via widget config (input_placeholder, welcome_title, etc.) —
  // these only apply when the override is empty. Detected from browser locale.
  var I18N = {
    en: { placeholder: 'Type a message…', hint: 'Press Enter to send', welcome: 'Hi! How can I help you today?', subtitle: 'Ask about reservations, loyalty program, hotel services, or anything else.', consentTitle: 'Privacy Consent', consentBtn: 'I agree, start chat', consentText: 'By chatting with us you agree to our privacy policy and the storage of your messages.', talkToPerson: "Talk to a person", handoffIntro: "Hi, I have a question.", leadTitle: "Can we reach you?", leadName: "Your name", leadEmail: "Email", leadPhone: "Phone", leadSubmit: "Send", leadSkip: "Not now", leadSending: "Sending…", leadThanks: "Thanks — we’ll be in touch.", voiceHint: "You can also use voice input.", branding: 'Powered by Hotel AI', offline: "We're currently offline. Leave a message and we'll get back to you.", somethingWrong: 'Sorry, something went wrong. Please try again.', notified: 'A team member has been notified and will reply shortly.', ratingHow: 'How was this conversation?', thanksRating: 'Thanks for your feedback!' },
    es: { placeholder: 'Escribe un mensaje…', hint: 'Pulsa Enter para enviar', welcome: '¡Hola! ¿En qué puedo ayudarte?', subtitle: 'Pregunta sobre reservas, programa de fidelidad o servicios del hotel.', consentTitle: 'Consentimiento', consentBtn: 'Acepto, iniciar chat', consentText: 'Al chatear con nosotros aceptas nuestra política de privacidad y el almacenamiento de tus mensajes.', talkToPerson: "Hablar con una persona", handoffIntro: "Hola, tengo una pregunta.", leadTitle: "¿Cómo podemos contactarte?", leadName: "Tu nombre", leadEmail: "Email", leadPhone: "Teléfono", leadSubmit: "Enviar", leadSkip: "Ahora no", leadSending: "Enviando…", leadThanks: "Gracias, te contactaremos.", voiceHint: "También puedes usar la voz.", branding: 'Con tecnología Hotel AI', offline: 'Actualmente estamos offline. Deja un mensaje y te responderemos.', somethingWrong: 'Lo siento, algo salió mal. Inténtalo de nuevo.', notified: 'Un miembro del equipo ha sido notificado y responderá en breve.', ratingHow: '¿Cómo fue esta conversación?', thanksRating: '¡Gracias por tus comentarios!' },
    fr: { placeholder: 'Tapez un message…', hint: 'Appuyez sur Entrée pour envoyer', welcome: 'Bonjour ! Comment puis-je vous aider ?', subtitle: 'Posez vos questions sur les réservations, le programme de fidélité ou les services.', consentTitle: 'Consentement', consentBtn: "J'accepte, démarrer le chat", consentText: 'En discutant avec nous, vous acceptez notre politique de confidentialité et le stockage de vos messages.', talkToPerson: "Parler à quelqu’un", handoffIntro: "Bonjour, j’ai une question.", leadTitle: "Comment vous joindre ?", leadName: "Votre nom", leadEmail: "E-mail", leadPhone: "Téléphone", leadSubmit: "Envoyer", leadSkip: "Plus tard", leadSending: "Envoi…", leadThanks: "Merci, nous vous recontactons.", voiceHint: "Vous pouvez aussi parler.", branding: 'Propulsé par Hotel AI', offline: 'Nous sommes actuellement hors ligne. Laissez un message et nous vous répondrons.', somethingWrong: 'Désolé, une erreur est survenue. Veuillez réessayer.', notified: 'Un membre de l\'équipe a été notifié et répondra bientôt.', ratingHow: 'Comment s\'est passée cette conversation ?', thanksRating: 'Merci pour vos commentaires !' },
    de: { placeholder: 'Nachricht schreiben…', hint: 'Eingabetaste zum Senden', welcome: 'Hallo! Wie kann ich helfen?', subtitle: 'Fragen Sie zu Reservierungen, Treueprogramm oder Hotelservices.', consentTitle: 'Datenschutz', consentBtn: 'Einverstanden, Chat starten', consentText: 'Durch das Chatten mit uns stimmen Sie unserer Datenschutzerklärung und der Speicherung Ihrer Nachrichten zu.', talkToPerson: "Mit einer Person sprechen", handoffIntro: "Hallo, ich habe eine Frage.", leadTitle: "Wie erreichen wir Sie?", leadName: "Ihr Name", leadEmail: "E-Mail", leadPhone: "Telefon", leadSubmit: "Senden", leadSkip: "Später", leadSending: "Senden…", leadThanks: "Danke — wir melden uns.", voiceHint: "Sie können auch sprechen.", branding: 'Bereitgestellt von Hotel AI', offline: 'Wir sind gerade offline. Hinterlassen Sie eine Nachricht und wir melden uns.', somethingWrong: 'Etwas ist schiefgelaufen. Bitte erneut versuchen.', notified: 'Ein Teammitglied wurde benachrichtigt und antwortet in Kürze.', ratingHow: 'Wie war diese Unterhaltung?', thanksRating: 'Danke für Ihr Feedback!' },
    it: { placeholder: 'Scrivi un messaggio…', hint: 'Premi Invio per inviare', welcome: 'Ciao! Come posso aiutarti?', subtitle: 'Chiedi informazioni su prenotazioni, programma fedeltà o servizi.', consentTitle: 'Privacy', consentBtn: 'Accetto, inizia chat', consentText: 'Chattando con noi accetti la nostra privacy policy e la conservazione dei messaggi.', talkToPerson: "Parla con una persona", handoffIntro: "Ciao, ho una domanda.", leadTitle: "Come possiamo contattarti?", leadName: "Il tuo nome", leadEmail: "Email", leadPhone: "Telefono", leadSubmit: "Invia", leadSkip: "Non ora", leadSending: "Invio…", leadThanks: "Grazie, ti ricontatteremo.", voiceHint: "Puoi anche usare la voce.", branding: 'Realizzato con Hotel AI', offline: 'Al momento siamo offline. Lascia un messaggio e ti risponderemo.', somethingWrong: 'Qualcosa è andato storto. Riprova.', notified: 'Un membro del team è stato avvisato e risponderà a breve.', ratingHow: "Com'è andata questa conversazione?", thanksRating: 'Grazie per il tuo feedback!' },
    pt: { placeholder: 'Escreva uma mensagem…', hint: 'Pressione Enter para enviar', welcome: 'Olá! Como posso ajudar?', subtitle: 'Pergunte sobre reservas, programa de fidelidade ou serviços do hotel.', consentTitle: 'Privacidade', consentBtn: 'Concordo, iniciar chat', consentText: 'Ao conversar conosco você aceita nossa política de privacidade e o armazenamento das suas mensagens.', talkToPerson: "Falar com uma pessoa", handoffIntro: "Olá, tenho uma pergunta.", leadTitle: "Como podemos falar consigo?", leadName: "O seu nome", leadEmail: "Email", leadPhone: "Telefone", leadSubmit: "Enviar", leadSkip: "Agora não", leadSending: "A enviar…", leadThanks: "Obrigado — entraremos em contacto.", voiceHint: "Também pode usar a voz.", branding: 'Desenvolvido por Hotel AI', offline: 'Estamos offline no momento. Deixe uma mensagem e retornaremos.', somethingWrong: 'Algo deu errado. Tente novamente.', notified: 'Um membro da equipe foi notificado e responderá em breve.', ratingHow: 'Como foi esta conversa?', thanksRating: 'Obrigado pelo feedback!' },
    ru: { placeholder: 'Введите сообщение…', hint: 'Нажмите Enter для отправки', welcome: 'Здравствуйте! Чем могу помочь?', subtitle: 'Спрашивайте о бронировании, программе лояльности или услугах отеля.', consentTitle: 'Согласие', consentBtn: 'Согласен, начать чат', consentText: 'Общаясь с нами, вы соглашаетесь с нашей политикой конфиденциальности и хранением ваших сообщений.', talkToPerson: "Связаться с человеком", handoffIntro: "Здравствуйте, у меня вопрос.", leadTitle: "Как с вами связаться?", leadName: "Ваше имя", leadEmail: "Email", leadPhone: "Телефон", leadSubmit: "Отправить", leadSkip: "Не сейчас", leadSending: "Отправка…", leadThanks: "Спасибо, мы свяжемся с вами.", voiceHint: "Можно говорить голосом.", branding: 'Работает на Hotel AI', offline: 'Сейчас мы офлайн. Оставьте сообщение, и мы ответим.', somethingWrong: 'Что-то пошло не так. Попробуйте ещё раз.', notified: 'Сотрудник был уведомлён и скоро ответит.', ratingHow: 'Как прошёл разговор?', thanksRating: 'Спасибо за отзыв!' }
  };
  function detectLang() {
    var l = (window.HotelChatConfig && window.HotelChatConfig.lang) || navigator.language || 'en';
    l = String(l).toLowerCase().slice(0, 2);
    return I18N[l] ? l : 'en';
  }
  var T = I18N[detectLang()];
  // GDPR consent: when widgetConfig.gdpr_consent_required is true, the visitor
  // must tick a consent box once before any message is sent. Persisted in
  // localStorage so they don't have to re-consent on every page load.
  var gdprAccepted = false;
  try { gdprAccepted = localStorage.getItem('htchat_gdpr_ok') === '1'; } catch (e) {}

  // ── Feature detection ──
  // Primary STT path: MediaRecorder → OpenAI Whisper via our /transcribe
  // endpoint. Browser-agnostic, supports every language Whisper does, and
  // runs inside an asyncronous "review before send" flow. Fallback: Web
  // Speech API on the rare browser where MediaRecorder/getUserMedia are
  // unavailable (older mobile Safari variants, some PWAs) — same manual-send
  // UX, just using the native engine.
  var SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  var hasMediaRecorder = typeof window.MediaRecorder !== 'undefined' &&
    navigator && navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function';
  var hasSTT = hasMediaRecorder || !!SpeechRecognition;
  var hasTTS = 'speechSynthesis' in window;

  // ── State ──
  var isOpen = false;

  // Lead capture. The admin settings for this shipped in the config payload
  // and nothing rendered them — `lead_capture_enabled`, its field list and its
  // delay were a settings card with no implementation behind it, on the
  // feature that is the widget's whole commercial point.
  var LEAD_KEY = 'htchat_lead_' + (cfg.key || 'default');
  var leadCaptured = false;
  var leadFormShown = false;
  var leadTimer = null;
  try { leadCaptured = localStorage.getItem(LEAD_KEY) === '1'; } catch (e) {}
  var isLoading = false;
  var isListening = false;
  var isSpeaking = false;
  var ttsEnabled = false;
  var recognition = null;
  // Initial best-guess BCP-47 locale; refined after each STT session or when
  // the user types in a language that differs from navigator.language.
  var lastUserLang = (function () {
    var n = navigator.language || 'en-US';
    if (n.indexOf('-') === -1) {
      var map = { en: 'en-US', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', it: 'it-IT',
        pt: 'pt-BR', ru: 'ru-RU', ja: 'ja-JP', ko: 'ko-KR', zh: 'zh-CN' };
      return map[n.toLowerCase()] || 'en-US';
    }
    return n;
  })();
  var isVoiceCall = false;
  var isVoiceConnecting = false;
  var voiceCallGeneration = 0;
  var voicePc = null; // WebRTC PeerConnection
  var voiceDataChannel = null;
  var voiceAudioEl = null;

  // ── Styles ──
  // Reset scoped to the roots this widget actually creates (#htchat-panel and
  // #htchat-launcher). It used to target #htchat-widget, which nothing ever
  // creates, so it applied to nothing and every widget inherited whatever the
  // host site did to div, p, button and input.
  //
  // It deliberately resets ONLY box-sizing and font-family. An earlier version
  // also zeroed margin and padding, which broke the widget the moment the
  // selector started matching: `#htchat-panel *` carries ID specificity, so it
  // beat every class rule in this file — .htchat-suggestion lost its pill
  // padding, the lead form collapsed, and the intro screen looked unstyled.
  // A reset that outranks the component styles it is meant to protect is worse
  // than no reset at all.
  var STYLES = '\
    #htchat-panel *, #htchat-launcher * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }\
    #htchat-launcher { position: fixed; z-index: 99998; width: 56px; height: 56px; border-radius: 50%; border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; box-shadow: 0 4px 20px rgba(0,0,0,0.25); transition: transform 0.2s, box-shadow 0.2s; }\
    #htchat-launcher:hover { transform: scale(1.08); box-shadow: 0 6px 28px rgba(0,0,0,0.35); }\
    #htchat-launcher svg { width: 24px; height: 24px; fill: white; }\
    #htchat-launcher .htchat-pulse { position: absolute; top: -2px; right: -2px; width: 12px; height: 12px; background: #22c55e; border-radius: 50%; border: 2px solid white; }\
    #htchat-panel { position: fixed; z-index: 99999; width: 380px; height: 560px; max-height: calc(100vh - 40px); max-height: calc(100dvh - 40px); border-radius: 16px; overflow: hidden; display: flex; flex-direction: column; box-shadow: 0 20px 60px rgba(0,0,0,0.3); transition: opacity 0.25s, transform 0.25s; background: #fff; }\
    #htchat-panel.hidden { opacity: 0; transform: translateY(20px) scale(0.95); pointer-events: none; }\
    #htchat-header { padding: 14px 16px; display: flex; align-items: center; justify-content: space-between; color: white; flex-shrink: 0; min-height: 64px; box-shadow: 0 1px 0 rgba(0,0,0,0.08), 0 4px 12px -6px rgba(0,0,0,0.2); position: relative; z-index: 2; }\
    #htchat-header-left { display: flex; align-items: center; gap: 12px; min-width: 0; flex: 1; }\
    /* Avatar: 40px circle with subtle gradient + border so the fallback (initial / sparkles) stays prominent on every color background. Image overlays the gradient when present. */\
    #htchat-header-avatar { width: 40px; height: 40px; border-radius: 50%; background: linear-gradient(135deg, rgba(255,255,255,0.30), rgba(255,255,255,0.08)); display: flex; align-items: center; justify-content: center; overflow: hidden; flex-shrink: 0; border: 1.5px solid rgba(255,255,255,0.55); box-shadow: 0 2px 6px rgba(0,0,0,0.18); font-weight: 700; font-size: 16px; color: #ffffff; letter-spacing: -0.02em; }\
    #htchat-header-avatar img { width: 100%; height: 100%; object-fit: cover; border-radius: 50%; }\
    #htchat-header-avatar svg { width: 20px; height: 20px; fill: #ffffff; opacity: 0.95; }\
    /* Small online-status pip on the avatar (only renders when subtitle is configured + status=online). */\
    #htchat-header-avatar-wrap { position: relative; flex-shrink: 0; }\
    #htchat-header-avatar-pip { position: absolute; bottom: 0; right: 0; width: 11px; height: 11px; border-radius: 50%; background: #10b981; border: 2px solid #ffffff; box-shadow: 0 1px 2px rgba(0,0,0,0.25); }\
    #htchat-header-info { display: flex; flex-direction: column; justify-content: center; min-width: 0; flex: 1; }\
    /* Title — pure white at weight 700 with a stronger shadow so it stays\
       readable against busy gradients (emerald template) and lighter primaries\
       (sky / amber). Opacity removed; we control the brightness via shadow\
       contrast instead. */\
    #htchat-header-info h3 { font-size: 16px; font-weight: 700; line-height: 1.2; letter-spacing: -0.01em; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #ffffff; text-shadow: 0 1px 3px rgba(0,0,0,0.35), 0 0 12px rgba(0,0,0,0.18); }\
    #htchat-header-info p { font-size: 12px; font-weight: 500; opacity: 0.95; line-height: 1.25; margin: 3px 0 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: flex; align-items: center; gap: 6px; color: #ffffff; text-shadow: 0 1px 2px rgba(0,0,0,0.30); }\
    #htchat-header-actions { display: flex; gap: 8px; align-items: center; margin-left: 10px; flex-shrink: 0; }\
    #htchat-header-actions button { background: rgba(255,255,255,0.16); border: 1px solid rgba(255,255,255,0.12); color: white; width: 32px; height: 32px; border-radius: 10px; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: background 0.2s, transform 0.15s, border-color 0.2s; }\
    #htchat-header-actions button:hover { background: rgba(255,255,255,0.28); border-color: rgba(255,255,255,0.22); }\
    #htchat-header-actions button:active { transform: scale(0.94); }\
    #htchat-header-actions button.active { background: rgba(255,255,255,0.32); }\
    #htchat-header-actions button svg { width: 15px; height: 15px; fill: currentColor; }\
    #htchat-messages { flex: 1; overflow-y: auto; padding: 12px 14px; background: #f9fafb; }\
    .htchat-msg { margin-bottom: 12px; display: flex; gap: 8px; }\
    .htchat-msg.user { justify-content: flex-end; }\
    .htchat-msg-col { display: flex; flex-direction: column; gap: 6px; max-width: 80%; min-width: 0; }\
    .htchat-msg.user .htchat-msg-col { align-items: flex-end; }\
    .htchat-msg-bubble { padding: 10px 14px; border-radius: 16px; font-size: 13px; line-height: 1.5; word-wrap: break-word; }\
    .htchat-msg.assistant .htchat-msg-bubble { background: white; color: #1f2937; border: 1px solid #e5e7eb; border-bottom-left-radius: 4px; }\
    .htchat-msg.user .htchat-msg-bubble { color: white; border-bottom-right-radius: 4px; }\
    .htchat-msg-bubble strong { font-weight: 600; }\
    .htchat-welcome { text-align: center; padding: 22px 18px 10px; }\
    .htchat-welcome-hint { font-size: 11.5px; margin-top: 6px; opacity: 0.9; }\
    .htchat-welcome-icon { width: 44px; height: 44px; border-radius: 14px; margin: 0 auto 10px; display: flex; align-items: center; justify-content: center; }\
    .htchat-welcome-icon svg { width: 22px; height: 22px; }\
    .htchat-welcome h3 { font-size: 15px; font-weight: 700; color: #1f2937; margin-bottom: 4px; letter-spacing: -0.01em; }\
    .htchat-welcome p { font-size: 12px; color: #6b7280; max-width: 260px; margin: 0 auto; line-height: 1.45; }\
    .htchat-suggestions { display: flex; flex-direction: row; flex-wrap: wrap; gap: 6px; margin-top: 14px; justify-content: center; }\
    .htchat-suggestion { background: white; border: 1px solid #e5e7eb; border-radius: 20px; padding: 6px 14px; font-size: 11.5px; color: #4b5563; text-align: center; cursor: pointer; transition: all 0.15s; white-space: nowrap; flex-shrink: 0; }\
    .htchat-suggestion:hover { border-color: currentColor; color: #1f2937; transform: translateY(-1px); box-shadow: 0 2px 8px rgba(0,0,0,0.08); background: #f9fafb; }\
    .htchat-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px; }\
    .htchat-action { display: inline-flex; align-items: center; gap: 6px; background: rgba(0,0,0,0.025); border: 1px solid rgba(0,0,0,0.08); border-radius: 999px; padding: 5px 12px 5px 10px; font-size: 11.5px; color: #1f2937; cursor: pointer; transition: all 0.18s ease; font-weight: 500; line-height: 1; white-space: nowrap; text-decoration: none; }\
    .htchat-action:hover { background: white; border-color: currentColor; transform: translateY(-1px); box-shadow: 0 4px 12px rgba(0,0,0,0.06); }\
    .htchat-action svg { width: 12px; height: 12px; flex-shrink: 0; opacity: 0.85; }\
    .htchat-action-whatsapp { color: #047857; border-color: rgba(4,120,87,0.22); background: rgba(4,120,87,0.06); }\
    .htchat-action-whatsapp:hover { background: rgba(4,120,87,0.12); border-color: #059669; }\
    .htchat-followups { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px; }\
    .htchat-followup { background: rgba(0,0,0,0.03); border: 1px solid rgba(0,0,0,0.06); border-radius: 999px; padding: 5px 11px; font-size: 11.5px; color: #4b5563; cursor: pointer; transition: all 0.18s ease; line-height: 1; white-space: nowrap; font-weight: 500; }\
    .htchat-followup:hover { background: white; border-color: currentColor; color: #1f2937; transform: translateY(-1px); box-shadow: 0 2px 8px rgba(0,0,0,0.05); }\
    #htchat-input-area { padding: 12px; border-top: 1px solid #e5e7eb; background: white; flex-shrink: 0; }\
    #htchat-input-row { display: flex; gap: 8px; align-items: flex-end; }\
    #htchat-input { flex: 1; border: 1px solid #e5e7eb; border-radius: 12px; padding: 10px 14px; font-size: 13px; resize: none; outline: none; min-height: 40px; max-height: 80px; transition: border-color 0.2s; }\
    #htchat-input:focus { border-color: currentColor; }\
    #htchat-input::placeholder { color: #9ca3af; }\
    #htchat-send-btn, #htchat-mic-btn { width: 38px; height: 38px; border-radius: 10px; border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: all 0.2s; flex-shrink: 0; }\
    #htchat-send-btn { color: white; }\
    #htchat-send-btn:disabled { opacity: 0.4; cursor: default; }\
    #htchat-send-btn svg, #htchat-mic-btn svg { width: 16px; height: 16px; fill: currentColor; }\
    #htchat-mic-btn { background: #f3f4f6; color: #6b7280; border: 1px solid #e5e7eb; }\
    #htchat-mic-btn:hover { color: #1f2937; border-color: #d1d5db; }\
    #htchat-mic-btn.recording { background: #ef4444; color: white; border-color: #ef4444; animation: htchat-pulse-mic 1.5s ease-in-out infinite; }\
    @keyframes htchat-pulse-mic { 0%, 100% { box-shadow: 0 0 0 0 rgba(239,68,68,0.4); } 50% { box-shadow: 0 0 0 8px rgba(239,68,68,0); } }\
    #htchat-input-hint { font-size: 10px; color: #9ca3af; margin-top: 4px; padding: 0 4px; display: flex; justify-content: space-between; }\
    #htchat-input-hint .recording-hint { color: #ef4444; display: flex; align-items: center; gap: 4px; }\
    #htchat-input-hint .recording-dot { width: 6px; height: 6px; background: #ef4444; border-radius: 50%; animation: htchat-pulse-mic 1s ease-in-out infinite; }\
    .htchat-room-cards { display: flex; flex-direction: column; gap: 10px; margin-top: 8px; }\
    .htchat-room-card { background: white; border: 1px solid #e5e7eb; border-radius: 14px; overflow: hidden; transition: box-shadow 0.2s, transform 0.2s; cursor: pointer; }\
    .htchat-room-card:hover { box-shadow: 0 4px 16px rgba(0,0,0,0.1); transform: translateY(-1px); }\
    .htchat-room-card-img { width: 100%; height: 140px; object-fit: cover; display: block; }\
    .htchat-room-card-body { padding: 12px 14px; }\
    .htchat-room-card-name { font-size: 14px; font-weight: 700; color: #1f2937; margin-bottom: 4px; }\
    .htchat-room-card-desc { font-size: 12px; color: #6b7280; line-height: 1.4; margin-bottom: 8px; }\
    .htchat-room-card-amenities { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 10px; }\
    .htchat-room-card-amenity { font-size: 10px; color: #4b5563; background: #f3f4f6; border-radius: 6px; padding: 3px 7px; }\
    .htchat-room-card-footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; }\
    .htchat-room-card-price { font-size: 16px; font-weight: 800; color: #1f2937; }\
    .htchat-room-card-price small { font-size: 11px; font-weight: 400; color: #6b7280; }\
    .htchat-room-card-info { font-size: 10px; color: #9ca3af; }\
    .htchat-room-card-book { padding: 8px 18px; border-radius: 10px; border: none; color: white; font-size: 12px; font-weight: 700; cursor: pointer; transition: opacity 0.2s; white-space: nowrap; }\
    .htchat-room-card-book:hover { opacity: 0.85; }\
    .htchat-service-card { display: flex; gap: 10px; background: white; border: 1px solid #e5e7eb; border-radius: 14px; padding: 10px; cursor: pointer; transition: box-shadow 0.2s, transform 0.2s; }\
    .htchat-service-card:hover { box-shadow: 0 4px 16px rgba(0,0,0,0.1); transform: translateY(-1px); }\
    .htchat-service-card-img { width: 72px; height: 72px; border-radius: 10px; object-fit: cover; flex-shrink: 0; background: #f3f4f6; }\
    .htchat-service-card-body { flex: 1; min-width: 0; display: flex; flex-direction: column; }\
    .htchat-service-card-cat { font-size: 10px; text-transform: uppercase; letter-spacing: 0.6px; color: #9ca3af; font-weight: 600; margin-bottom: 2px; }\
    .htchat-service-card-name { font-size: 13px; font-weight: 700; color: #1f2937; line-height: 1.25; }\
    .htchat-service-card-desc { font-size: 11px; color: #6b7280; line-height: 1.4; margin-top: 2px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }\
    .htchat-service-card-footer { display: flex; align-items: center; justify-content: space-between; margin-top: 6px; gap: 8px; }\
    .htchat-service-card-meta { font-size: 11px; color: #6b7280; }\
    .htchat-service-card-price { font-size: 14px; font-weight: 800; color: #1f2937; }\
    .htchat-confirm-card { background: white; border: 1px solid #e5e7eb; border-radius: 14px; padding: 14px; margin-top: 8px; }\
    .htchat-confirm-card-title { font-size: 12px; text-transform: uppercase; letter-spacing: 0.6px; color: #9ca3af; font-weight: 600; margin-bottom: 8px; }\
    .htchat-confirm-card-service { font-size: 15px; font-weight: 700; color: #1f2937; margin-bottom: 8px; }\
    .htchat-confirm-card-row { display: flex; justify-content: space-between; font-size: 12px; color: #4b5563; padding: 3px 0; gap: 12px; }\
    .htchat-confirm-card-row strong { color: #1f2937; font-weight: 600; text-align: right; word-break: break-word; }\
    .htchat-confirm-card-total { display: flex; justify-content: space-between; font-size: 14px; font-weight: 700; color: #1f2937; border-top: 1px solid #e5e7eb; padding-top: 8px; margin-top: 8px; }\
    .htchat-confirm-card-actions { display: flex; gap: 8px; margin-top: 12px; }\
    .htchat-confirm-card-btn { flex: 1; padding: 10px 12px; border-radius: 10px; border: none; font-size: 13px; font-weight: 700; cursor: pointer; transition: opacity 0.2s, background 0.2s; }\
    .htchat-confirm-card-btn-primary { color: white; }\
    .htchat-confirm-card-btn-primary:hover:not(:disabled) { opacity: 0.85; }\
    .htchat-confirm-card-btn-primary:disabled { opacity: 0.6; cursor: default; }\
    .htchat-confirm-card-btn-secondary { background: #f3f4f6; color: #4b5563; border: 1px solid #e5e7eb; }\
    .htchat-confirm-card-btn-secondary:hover { background: #e5e7eb; }\
    .htchat-confirm-card.done { border-color: #86efac; background: #f0fdf4; }\
    .htchat-confirm-card.error { border-color: #fca5a5; background: #fef2f2; }\
    .htchat-confirm-card-status { font-size: 12px; color: #16a34a; margin-top: 8px; font-weight: 600; }\
    .htchat-confirm-card.error .htchat-confirm-card-status { color: #dc2626; }\
    .htchat-typing { display: flex; gap: 4px; padding: 4px 0; }\
    .htchat-typing span { width: 6px; height: 6px; border-radius: 50%; animation: htchat-bounce 1.4s ease-in-out infinite; }\
    .htchat-typing span:nth-child(2) { animation-delay: 0.2s; }\
    .htchat-typing span:nth-child(3) { animation-delay: 0.4s; }\
    @keyframes htchat-bounce { 0%, 60%, 100% { transform: translateY(0); } 30% { transform: translateY(-6px); } }\
    #htchat-header-actions #htchat-handoff-btn { background: #25D366; color: #ffffff; border: none; box-shadow: 0 2px 8px rgba(37,211,102,0.35); }\
    #htchat-header-actions #htchat-handoff-btn:hover { background: #1ebe5b; transform: translateY(-1px); }\
    #htchat-header-actions #htchat-handoff-btn svg { width: 16px; height: 16px; fill: currentColor; }\
    #htchat-header-actions #htchat-voice-call-btn { background: #22c55e; color: white; border: none; width: 36px; height: 36px; border-radius: 10px; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: all 0.2s; flex-shrink: 0; box-shadow: 0 3px 10px rgba(34,197,94,0.4), 0 0 0 2px rgba(255,255,255,0.15) inset; position: relative; }\
    #htchat-header-actions #htchat-voice-call-btn:hover { background: #16a34a; transform: translateY(-1px); box-shadow: 0 6px 18px rgba(34,197,94,0.55), 0 0 0 2px rgba(255,255,255,0.2) inset; }\
    #htchat-header-actions #htchat-voice-call-btn::after { content: ""; position: absolute; inset: -3px; border-radius: 12px; border: 2px solid rgba(34,197,94,0.4); animation: htchat-call-ring 2s ease-in-out infinite; pointer-events: none; }\
    #htchat-header-actions #htchat-voice-call-btn.active { background: #ef4444; animation: htchat-pulse-mic 1.5s ease-in-out infinite; box-shadow: 0 4px 14px rgba(239,68,68,0.55), 0 0 0 2px rgba(255,255,255,0.15) inset; }\
    #htchat-header-actions #htchat-voice-call-btn.active::after { border-color: rgba(239,68,68,0.5); }\
    #htchat-header-actions #htchat-voice-call-btn svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2.2; }\
    @keyframes htchat-call-ring { 0% { transform: scale(1); opacity: 0.9; } 100% { transform: scale(1.25); opacity: 0; } }\
    #htchat-voice-overlay { position: absolute; inset: 0; background: rgba(0,0,0,0.85); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px; z-index: 10; border-radius: 16px; }\
    #htchat-voice-overlay .voice-wave { width: 80px; height: 80px; border-radius: 50%; display: flex; align-items: center; justify-content: center; position: relative; }\
    #htchat-voice-overlay .voice-wave::before { content: ""; position: absolute; inset: -8px; border-radius: 50%; border: 2px solid rgba(255,255,255,0.2); animation: htchat-voice-ring 2s ease-in-out infinite; }\
    #htchat-voice-overlay .voice-wave::after { content: ""; position: absolute; inset: -20px; border-radius: 50%; border: 2px solid rgba(255,255,255,0.1); animation: htchat-voice-ring 2s ease-in-out infinite 0.5s; }\
    #htchat-voice-overlay .voice-wave svg { width: 32px; height: 32px; fill: none; stroke: white; stroke-width: 2; }\
    #htchat-voice-overlay p { color: white; font-size: 14px; font-weight: 500; }\
    #htchat-voice-overlay .voice-status { color: rgba(255,255,255,0.6); font-size: 12px; }\
    #htchat-voice-overlay .end-call-btn { background: #ef4444; color: white; border: none; padding: 12px 28px; border-radius: 24px; font-size: 14px; font-weight: 600; cursor: pointer; display: flex; align-items: center; gap: 8px; margin-top: 8px; transition: background 0.2s; }\
    #htchat-voice-overlay .end-call-btn:hover { background: #dc2626; }\
    #htchat-voice-overlay .end-call-btn svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; }\
    @keyframes htchat-voice-ring { 0% { transform: scale(1); opacity: 1; } 100% { transform: scale(1.4); opacity: 0; } }\
    #htchat-panel.htchat-popup { border-radius: 20px !important; }\
    #htchat-panel.htchat-bubble { border-radius: 28px !important; box-shadow: 0 28px 80px rgba(0,0,0,0.28), 0 8px 24px rgba(0,0,0,0.12) !important; }\
    #htchat-panel.htchat-bubble .htchat-msg-bubble { border-radius: 20px !important; }\
    #htchat-panel.htchat-bubble .htchat-msg.assistant .htchat-msg-bubble { border-bottom-left-radius: 4px !important; }\
    #htchat-panel.htchat-bubble .htchat-msg.user .htchat-msg-bubble { border-bottom-right-radius: 4px !important; }\
    #htchat-panel.htchat-bubble #htchat-messages { background: #eef0f4 !important; }\
    #htchat-panel.htchat-bubble #htchat-header { padding: 16px 18px; }\
    #htchat-launcher.htchat-bubble { overflow: visible !important; }\
    #htchat-launcher.htchat-bubble::before { content: ""; position: absolute; inset: -7px; border-radius: 50%; border: 2px solid currentColor; animation: htchat-launcher-ring 2.4s ease-out 0.3s infinite; pointer-events: none; }\
    #htchat-launcher.htchat-bubble::after { content: ""; position: absolute; inset: -14px; border-radius: 50%; border: 2px solid currentColor; animation: htchat-launcher-ring 2.4s ease-out 1.1s infinite; pointer-events: none; }\
    @keyframes htchat-launcher-ring { 0% { transform: scale(0.7); opacity: 0.45; } 100% { transform: scale(1.5); opacity: 0; } }\
    #htchat-launcher.htchat-anim-pulse { animation: htchat-anim-pulse 2s ease-in-out infinite; }\
    #htchat-launcher.htchat-anim-pulse::before { content: ""; position: absolute; inset: -6px; border-radius: inherit; background: currentColor; opacity: 0; animation: htchat-anim-pulse-ring 2s ease-out infinite; pointer-events: none; }\
    @keyframes htchat-anim-pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.06); } }\
    @keyframes htchat-anim-pulse-ring { 0% { transform: scale(0.85); opacity: 0.4; } 100% { transform: scale(1.6); opacity: 0; } }\
    #htchat-launcher.htchat-anim-ring { overflow: visible !important; }\
    #htchat-launcher.htchat-anim-ring::before { content: ""; position: absolute; inset: -6px; border-radius: inherit; border: 2px solid currentColor; animation: htchat-anim-ring-wave 2s ease-out infinite; pointer-events: none; }\
    #htchat-launcher.htchat-anim-ring::after { content: ""; position: absolute; inset: -13px; border-radius: inherit; border: 2px solid currentColor; animation: htchat-anim-ring-wave 2s ease-out 0.7s infinite; pointer-events: none; }\
    @keyframes htchat-anim-ring-wave { 0% { transform: scale(0.75); opacity: 0.6; } 100% { transform: scale(1.4); opacity: 0; } }\
    #htchat-launcher.htchat-anim-bounce { animation: htchat-anim-bounce 2.4s ease-in-out infinite; }\
    @keyframes htchat-anim-bounce { 0%, 100% { transform: translateY(0); } 20% { transform: translateY(-8px); } 40% { transform: translateY(0); } 60% { transform: translateY(-4px); } 80% { transform: translateY(0); } }\
    #htchat-launcher.htchat-anim-shake { animation: htchat-anim-shake 3s ease-in-out infinite; }\
    @keyframes htchat-anim-shake { 0%, 80%, 100% { transform: rotate(0deg); } 82% { transform: rotate(-12deg); } 84% { transform: rotate(12deg); } 86% { transform: rotate(-10deg); } 88% { transform: rotate(10deg); } 90% { transform: rotate(-6deg); } 92% { transform: rotate(6deg); } 94% { transform: rotate(0deg); } }\
    #htchat-panel.htchat-minimal { border-radius: 6px !important; box-shadow: 0 4px 20px rgba(0,0,0,0.09), 0 0 0 1px rgba(0,0,0,0.07) !important; }\
    #htchat-panel.htchat-minimal .htchat-msg-bubble { border-radius: 8px !important; }\
    #htchat-panel.htchat-minimal .htchat-msg.assistant .htchat-msg-bubble { border-bottom-left-radius: 2px !important; }\
    #htchat-panel.htchat-minimal .htchat-msg.user .htchat-msg-bubble { border-bottom-right-radius: 2px !important; }\
    #htchat-panel.htchat-minimal #htchat-header { padding: 10px 14px; }\
    #htchat-launcher.htchat-minimal { border-radius: 22px !important; width: auto !important; height: 44px !important; padding: 0 16px !important; gap: 7px; font-size: 13px; font-weight: 600; }\
    #htchat-launcher.htchat-minimal svg { width: 18px !important; height: 18px !important; }\
    #htchat-launcher.htchat-minimal .htchat-pulse { top: -1px !important; right: -1px !important; }\
    @media (max-width: 600px) {\
      #htchat-panel:not(.htchat-classic) { width: 100vw !important; height: 78dvh !important; max-height: 78dvh !important; right: 0 !important; left: 0 !important; bottom: 0 !important; top: auto !important; border-radius: 22px 22px 0 0 !important; }\
      #htchat-panel.htchat-classic { width: 100vw !important; height: 100% !important; height: 100dvh !important; max-height: 100dvh !important; right: 0 !important; left: 0 !important; bottom: 0 !important; top: 0 !important; border-radius: 0 !important; }\
      #htchat-panel.htchat-popup { width: calc(100vw - 32px) !important; max-width: 420px !important; height: 520px !important; max-height: calc(100dvh - 32px) !important; right: 16px !important; left: auto !important; bottom: 16px !important; top: auto !important; border-radius: 20px !important; }\
      #htchat-panel.htchat-bubble { height: 82dvh !important; max-height: 82dvh !important; border-radius: 28px 28px 0 0 !important; }\
      #htchat-panel.htchat-minimal { height: 62dvh !important; max-height: 62dvh !important; border-radius: 14px 14px 0 0 !important; }\
      #htchat-launcher { bottom: 16px !important; }\
      #htchat-header { padding-top: max(14px, env(safe-area-inset-top)); padding-left: max(16px, env(safe-area-inset-left)); padding-right: max(16px, env(safe-area-inset-right)); }\
      #htchat-input-area { padding-bottom: max(12px, env(safe-area-inset-bottom)); padding-left: max(12px, env(safe-area-inset-left)); padding-right: max(12px, env(safe-area-inset-right)); }\
      #htchat-input { font-size: 16px; }\
      #htchat-mic-btn, #htchat-send-btn { width: 44px !important; height: 44px !important; }\
      .htchat-suggestion { padding: 9px 14px !important; font-size: 12.5px !important; }\
      #htchat-input-hint { display: none !important; }\
    }\
    /* ═══ Premium template overrides ════════════════════════════════════ */\
    /* Onyx Gold — dark glass panel + gold shimmer launcher */\
    #htchat-panel.htchat-tpl-onyx_gold { background: #0f0c08 !important; box-shadow: 0 30px 80px rgba(0,0,0,0.45), 0 0 0 1px rgba(201,168,76,0.18) !important; }\
    #htchat-panel.htchat-tpl-onyx_gold #htchat-messages { background: #0f0c08 !important; }\
    #htchat-panel.htchat-tpl-onyx_gold #htchat-header { backdrop-filter: blur(14px); border-bottom: 1px solid rgba(201,168,76,0.2); }\
    #htchat-panel.htchat-tpl-onyx_gold #htchat-input-area { background: #130f09 !important; border-top: 1px solid rgba(201,168,76,0.15) !important; }\
    #htchat-panel.htchat-tpl-onyx_gold #htchat-input { background: #1a1410 !important; border-color: rgba(201,168,76,0.25) !important; color: #f5e8c6 !important; }\
    #htchat-panel.htchat-tpl-onyx_gold .htchat-welcome h3 { color: #f5e8c6 !important; letter-spacing: 0.01em; }\
    #htchat-panel.htchat-tpl-onyx_gold .htchat-welcome p { color: rgba(245,232,198,0.7) !important; }\
    #htchat-panel.htchat-tpl-onyx_gold .htchat-suggestion { background: rgba(201,168,76,0.08) !important; border-color: rgba(201,168,76,0.3) !important; color: #e6d49a !important; }\
    #htchat-panel.htchat-tpl-onyx_gold .htchat-action { background: rgba(201,168,76,0.08) !important; border-color: rgba(201,168,76,0.28) !important; color: #e6d49a !important; }\
    #htchat-panel.htchat-tpl-onyx_gold .htchat-action:hover { background: rgba(201,168,76,0.18) !important; border-color: #c9a84c !important; }\
    #htchat-panel.htchat-tpl-onyx_gold .htchat-followup { background: rgba(201,168,76,0.05) !important; border-color: rgba(201,168,76,0.18) !important; color: rgba(245,232,198,0.8) !important; }\
    #htchat-panel.htchat-tpl-onyx_gold .htchat-followup:hover { background: rgba(201,168,76,0.12) !important; color: #f5e8c6 !important; }\
    #htchat-launcher.htchat-tpl-onyx_gold { background: linear-gradient(135deg, #c9a84c 0%, #8a6f2d 100%) !important; box-shadow: 0 8px 32px rgba(201,168,76,0.4), inset 0 1px 0 rgba(255,255,255,0.25) !important; }\
    #htchat-launcher.htchat-tpl-onyx_gold::after { content: ""; position: absolute; inset: 0; border-radius: inherit; background: linear-gradient(135deg, transparent 40%, rgba(255,255,255,0.2) 50%, transparent 60%); animation: htchat-shimmer 3.5s ease-in-out infinite; pointer-events: none; }\
    @keyframes htchat-shimmer { 0%, 100% { transform: translateX(-100%); opacity: 0; } 50% { transform: translateX(100%); opacity: 1; } }\
    \
    /* Ivory Minimal — editorial flat look */\
    #htchat-panel.htchat-tpl-ivory_minimal { background: #fafaf9 !important; box-shadow: 0 4px 24px rgba(0,0,0,0.08), 0 0 0 1px rgba(0,0,0,0.06) !important; border-radius: 8px !important; }\
    #htchat-panel.htchat-tpl-ivory_minimal #htchat-messages { background: #fafaf9 !important; }\
    #htchat-panel.htchat-tpl-ivory_minimal #htchat-header { letter-spacing: 0.02em; text-transform: uppercase; font-size: 12px; }\
    #htchat-panel.htchat-tpl-ivory_minimal #htchat-header-info h3 { font-weight: 600; font-size: 11.5px !important; }\
    #htchat-panel.htchat-tpl-ivory_minimal .htchat-msg-bubble { border-radius: 6px !important; }\
    #htchat-launcher.htchat-tpl-ivory_minimal { background: #1f1f1f !important; box-shadow: 0 2px 14px rgba(0,0,0,0.2), inset 0 1px 0 rgba(255,255,255,0.08) !important; }\
    \
    /* Emerald Suite — resort spa warmth */\
    #htchat-panel.htchat-tpl-emerald_suite { box-shadow: 0 24px 60px rgba(16,185,129,0.18), 0 0 0 1px rgba(16,185,129,0.12) !important; }\
    #htchat-panel.htchat-tpl-emerald_suite #htchat-header { background: linear-gradient(135deg, #10b981 0%, #065f46 100%) !important; }\
    #htchat-panel.htchat-tpl-emerald_suite #htchat-messages { background: linear-gradient(180deg, #ffffff 0%, #f0fdf4 100%) !important; }\
    #htchat-launcher.htchat-tpl-emerald_suite { background: linear-gradient(135deg, #10b981 0%, #065f46 100%) !important; box-shadow: 0 10px 28px rgba(16,185,129,0.45), inset 0 1px 0 rgba(255,255,255,0.2) !important; }\
    \
    /* Midnight Glass — frosted indigo neon */\
    #htchat-panel.htchat-tpl-midnight_glass { background: rgba(15,23,42,0.92) !important; backdrop-filter: blur(20px); box-shadow: 0 28px 72px rgba(99,102,241,0.35), 0 0 0 1px rgba(99,102,241,0.25) !important; }\
    #htchat-panel.htchat-tpl-midnight_glass #htchat-messages { background: transparent !important; }\
    #htchat-panel.htchat-tpl-midnight_glass #htchat-input-area { background: rgba(30,41,59,0.6) !important; border-top: 1px solid rgba(99,102,241,0.2) !important; }\
    #htchat-panel.htchat-tpl-midnight_glass #htchat-input { background: rgba(15,23,42,0.6) !important; border-color: rgba(99,102,241,0.3) !important; color: #e0e7ff !important; }\
    #htchat-panel.htchat-tpl-midnight_glass .htchat-welcome h3 { color: #e0e7ff !important; }\
    #htchat-panel.htchat-tpl-midnight_glass .htchat-welcome p { color: rgba(224,231,255,0.7) !important; }\
    #htchat-panel.htchat-tpl-midnight_glass .htchat-suggestion { background: rgba(99,102,241,0.12) !important; border-color: rgba(99,102,241,0.35) !important; color: #c7d2fe !important; }\
    #htchat-panel.htchat-tpl-midnight_glass .htchat-action { background: rgba(99,102,241,0.12) !important; border-color: rgba(99,102,241,0.32) !important; color: #c7d2fe !important; }\
    #htchat-panel.htchat-tpl-midnight_glass .htchat-action:hover { background: rgba(99,102,241,0.22) !important; border-color: #818cf8 !important; }\
    #htchat-panel.htchat-tpl-midnight_glass .htchat-followup { background: rgba(99,102,241,0.06) !important; border-color: rgba(99,102,241,0.2) !important; color: rgba(199,210,254,0.8) !important; }\
    #htchat-panel.htchat-tpl-midnight_glass .htchat-followup:hover { background: rgba(99,102,241,0.16) !important; color: #e0e7ff !important; }\
    #htchat-launcher.htchat-tpl-midnight_glass { background: linear-gradient(135deg, #6366f1 0%, #3730a3 100%) !important; box-shadow: 0 0 0 0 rgba(99,102,241,0.5), 0 10px 30px rgba(99,102,241,0.5) !important; animation: htchat-neon-pulse 2.6s ease-in-out infinite; }\
    @keyframes htchat-neon-pulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(99,102,241,0.5), 0 10px 30px rgba(99,102,241,0.5); } 50% { box-shadow: 0 0 0 10px rgba(99,102,241,0), 0 14px 40px rgba(99,102,241,0.65); } }\
    \
    /* Boutique Rose — warm hospitality */\
    #htchat-panel.htchat-tpl-boutique_rose { box-shadow: 0 24px 60px rgba(190,24,93,0.18), 0 0 0 1px rgba(190,24,93,0.1) !important; }\
    #htchat-panel.htchat-tpl-boutique_rose #htchat-header { background: linear-gradient(135deg, #be185d 0%, #831843 100%) !important; }\
    #htchat-panel.htchat-tpl-boutique_rose #htchat-messages { background: #fffbf7 !important; }\
    #htchat-launcher.htchat-tpl-boutique_rose { background: linear-gradient(135deg, #be185d 0%, #831843 100%) !important; box-shadow: 0 10px 28px rgba(190,24,93,0.4), inset 0 1px 0 rgba(255,255,255,0.2) !important; }\
    \
    /* Coastal Breeze — beachfront airy */\
    #htchat-panel.htchat-tpl-coastal_breeze { box-shadow: 0 24px 60px rgba(8,145,178,0.18), 0 0 0 1px rgba(8,145,178,0.12) !important; }\
    #htchat-panel.htchat-tpl-coastal_breeze #htchat-header { background: linear-gradient(135deg, #0891b2 0%, #155e75 100%) !important; }\
    #htchat-panel.htchat-tpl-coastal_breeze #htchat-messages { background: linear-gradient(180deg, #f0fdff 0%, #ecfeff 100%) !important; }\
    #htchat-launcher.htchat-tpl-coastal_breeze { background: linear-gradient(135deg, #0891b2 0%, #155e75 100%) !important; box-shadow: 0 10px 28px rgba(8,145,178,0.4), inset 0 1px 0 rgba(255,255,255,0.2) !important; }\
    \
    /* Night Concierge — navy + copper */\
    #htchat-panel.htchat-tpl-concierge { background: #0f172a !important; box-shadow: 0 28px 70px rgba(0,0,0,0.5), 0 0 0 1px rgba(217,119,6,0.22) !important; }\
    #htchat-panel.htchat-tpl-concierge #htchat-header { background: linear-gradient(135deg, #d97706 0%, #1e293b 100%) !important; border-bottom: 1px solid rgba(217,119,6,0.3); }\
    #htchat-panel.htchat-tpl-concierge #htchat-messages { background: #0f172a !important; }\
    #htchat-panel.htchat-tpl-concierge #htchat-input-area { background: #1e293b !important; border-top: 1px solid rgba(217,119,6,0.2) !important; }\
    #htchat-panel.htchat-tpl-concierge #htchat-input { background: #0f172a !important; border-color: rgba(217,119,6,0.3) !important; color: #fde68a !important; }\
    #htchat-panel.htchat-tpl-concierge .htchat-welcome h3 { color: #fde68a !important; }\
    #htchat-panel.htchat-tpl-concierge .htchat-welcome p { color: rgba(253,230,138,0.72) !important; }\
    #htchat-panel.htchat-tpl-concierge .htchat-suggestion { background: rgba(217,119,6,0.1) !important; border-color: rgba(217,119,6,0.35) !important; color: #fcd34d !important; }\
    #htchat-panel.htchat-tpl-concierge .htchat-action { background: rgba(217,119,6,0.1) !important; border-color: rgba(217,119,6,0.32) !important; color: #fcd34d !important; }\
    #htchat-panel.htchat-tpl-concierge .htchat-action:hover { background: rgba(217,119,6,0.2) !important; border-color: #f59e0b !important; }\
    #htchat-panel.htchat-tpl-concierge .htchat-followup { background: rgba(217,119,6,0.06) !important; border-color: rgba(217,119,6,0.18) !important; color: rgba(252,211,77,0.85) !important; }\
    #htchat-panel.htchat-tpl-concierge .htchat-followup:hover { background: rgba(217,119,6,0.16) !important; color: #fde68a !important; }\
    #htchat-launcher.htchat-tpl-concierge { background: linear-gradient(135deg, #d97706 0%, #92400e 100%) !important; box-shadow: 0 10px 30px rgba(217,119,6,0.45), inset 0 1px 0 rgba(255,255,255,0.15) !important; }\
    \
    /* Opening animation — all non-classic templates get a polished slide-up-fade */\
    #htchat-panel.htchat-tpl-onyx_gold:not(.hidden), #htchat-panel.htchat-tpl-midnight_glass:not(.hidden),\
    #htchat-panel.htchat-tpl-emerald_suite:not(.hidden), #htchat-panel.htchat-tpl-boutique_rose:not(.hidden),\
    #htchat-panel.htchat-tpl-coastal_breeze:not(.hidden), #htchat-panel.htchat-tpl-concierge:not(.hidden) {\
      animation: htchat-tpl-enter 0.42s cubic-bezier(0.22, 1, 0.36, 1);\
    }\
    @keyframes htchat-tpl-enter { from { opacity: 0; transform: translateY(16px) scale(0.97); } to { opacity: 1; transform: translateY(0) scale(1); } }\
  ';

  // ── SVG Icons ──
  var ICONS = {
    chat: '<svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    message: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>',
    support: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 18.72a9.094 9.094 0 0 0 3.741-.479 3 3 0 0 0-4.682-2.72m.94 3.198.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0 1 12 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 0 1 6 18.719m12 0a5.971 5.971 0 0 0-.941-3.197m0 0A5.995 5.995 0 0 0 12 12.75a5.995 5.995 0 0 0-5.058 2.772m0 0a3 3 0 0 0-4.681 2.72 8.986 8.986 0 0 0 3.74.477m.94-3.197a5.971 5.971 0 0 0-.94 3.197M15 6.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm6 3a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0zm-13.5 0a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0z"/></svg>',
    question: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    sales: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>',
    quote: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M14.017 21v-7.391c0-5.704 3.731-9.57 8.983-10.609l.995 2.151c-2.432.917-3.995 3.638-3.995 5.849h4v10h-9.983zm-14.017 0v-7.391c0-5.704 3.748-9.57 9-10.609l.996 2.151c-2.433.917-3.996 3.638-3.996 5.849h3.983v10h-9.983z"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>',
    mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>',
    micOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="1" y1="1" x2="23" y2="23"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6"/><path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2c0 .76-.12 1.49-.34 2.18"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>',
    volume: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>',
    volumeOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>',
    sparkles: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l1.91 5.63L20 10.5l-4.69 3.19L16.82 20 12 16.5 7.18 20l1.51-6.31L4 10.5l6.09-1.87z"/></svg>',
    phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>',
    phoneOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91"/><line x1="1" y1="1" x2="23" y2="23"/></svg>',
    whatsapp: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.501-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.999-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413"/></svg>',
    external: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>',
  };

  /**
   * One delegated click handler for every suggestion chip.
   *
   * Chips are rendered by two different code paths (the welcome screen and
   * popup quick replies) and both re-render their container, so per-button
   * listeners would have to be re-attached on every render. Delegation from the
   * panel survives all of it and is installed once.
   *
   * The value travels in a data attribute rather than an inline onclick, which
   * is what makes chip text ordinary data instead of executable JavaScript.
   */
  function bindSuggestionClicks() {
    var panel = document.getElementById('htchat-panel');
    if (!panel || panel.dataset.htchatSuggestionsBound === '1') return;
    panel.dataset.htchatSuggestionsBound = '1';

    panel.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest
        ? e.target.closest('[data-htchat-suggestion]')
        : null;
      if (!btn || !panel.contains(btn)) return;

      e.preventDefault();

      var text = btn.getAttribute('data-htchat-suggestion') || '';
      if (!text.trim()) return;

      var input = document.getElementById('htchat-input');
      if (input) input.value = text;

      var send = document.getElementById('htchat-send-btn');
      if (send) send.disabled = false;

      // Send directly rather than synthesising a click on the button: the
      // button may be disabled by an in-flight request, and sendMessage()
      // already reads the input.
      sendMessage();
    });
  }

  /**
   * Ask for the visitor's details, once, after the configured delay.
   *
   * Built from DOM nodes rather than the message-HTML pipeline: this card
   * holds inputs whose values are visitor-authored, and that pipeline
   * interpolates into markup. Keeping it out of there means a typed value
   * cannot become markup.
   */
  function scheduleLeadCapture() {
    if (leadTimer || leadCaptured || leadFormShown) return;

    var lc = widgetConfig && widgetConfig.lead_capture;
    if (!lc || !lc.enabled) return;

    // Only once the visitor has actually said something. Scheduling from
    // panel-open put a contact form on the intro screen before anyone had
    // spoken — it crowded the greeting, pushed the heading out of view, and
    // asked for an email in exchange for nothing.
    var engaged = messages.some(function (m) { return m.role === 'user'; });
    if (!engaged) return;

    var fields = lc.fields || {};
    if (!fields.name && !fields.email && !fields.phone) return;

    // `delay` is seconds, floored at 5. Asking the instant the panel opens,
    // before the visitor has said anything, is the fastest way to get the
    // widget closed.
    var wait = Math.max(Number(lc.delay) || 0, 5) * 1000;
    leadTimer = setTimeout(showLeadCaptureForm, wait);
  }

  function showLeadCaptureForm() {
    if (leadCaptured || leadFormShown) return;
    var container = document.getElementById('htchat-messages');
    if (!container) return;

    var lc = (widgetConfig && widgetConfig.lead_capture) || {};
    var fields = lc.fields || {};
    leadFormShown = true;

    var wrap = document.createElement('div');
    wrap.className = 'htchat-msg assistant';
    wrap.id = 'htchat-lead-card';

    var bubble = document.createElement('div');
    bubble.className = 'htchat-msg-bubble';
    bubble.style.background = (widgetConfig && widgetConfig.bot_bubble_color) || '#f3f4f6';
    bubble.style.color = (widgetConfig && widgetConfig.bot_bubble_text) || '#1f2937';

    var title = document.createElement('div');
    title.style.cssText = 'font-size:13px;font-weight:600;margin-bottom:8px';
    title.textContent = T.leadTitle;
    bubble.appendChild(title);

    var inputs = {};
    [['name', T.leadName], ['email', T.leadEmail], ['phone', T.leadPhone]].forEach(function (pair) {
      if (!fields[pair[0]]) return;
      var i = document.createElement('input');
      i.type = pair[0] === 'email' ? 'email' : (pair[0] === 'phone' ? 'tel' : 'text');
      i.placeholder = pair[1];
      i.setAttribute('aria-label', pair[1]);
      i.style.cssText = 'width:100%;box-sizing:border-box;margin-bottom:6px;padding:8px 10px;border:1px solid rgba(0,0,0,0.12);border-radius:8px;font-size:13px;font-family:inherit';
      bubble.appendChild(i);
      inputs[pair[0]] = i;
    });

    var row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px;align-items:center;margin-top:4px';

    var send = document.createElement('button');
    send.type = 'button';
    send.textContent = T.leadSubmit;
    send.style.cssText = 'background:' + getColor() + ';color:#fff;border:none;border-radius:8px;padding:8px 14px;font-size:13px;font-weight:600;cursor:pointer;font-family:inherit';

    var skip = document.createElement('button');
    skip.type = 'button';
    skip.textContent = T.leadSkip;
    skip.style.cssText = 'background:none;border:none;color:currentColor;opacity:0.6;font-size:12px;cursor:pointer;font-family:inherit';

    // Dismissal is remembered. Being asked again on the next page is worse
    // than never being asked.
    skip.onclick = function () {
      leadCaptured = true;
      try { localStorage.setItem(LEAD_KEY, '1'); } catch (e) {}
      wrap.remove();
    };

    send.onclick = function () {
      var payload = Object.assign({ session_id: sessionId, page_url: location.href }, marketingPayload());
      var any = false;
      Object.keys(inputs).forEach(function (k) {
        var v = inputs[k].value.trim();
        if (v) { payload[k] = v; any = true; }
      });
      if (!any) return;

      send.disabled = true;
      send.textContent = T.leadSending;

      fetch(API + '/lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).then(function (r) {
        if (!r.ok) throw new Error('lead failed');
        return r.json();
      }).then(function (data) {
        if (!data || data.success !== true) throw new Error('lead not confirmed');
        try { reportConfirmedLead(data); } catch (_) {}
        leadCaptured = true;
        try { localStorage.setItem(LEAD_KEY, '1'); } catch (e) {}
        bubble.textContent = T.leadThanks;
      }).catch(function () {
        send.disabled = false;
        send.textContent = T.leadSubmit;
      });
    };

    row.appendChild(send);
    row.appendChild(skip);
    bubble.appendChild(row);
    wrap.appendChild(bubble);
    container.appendChild(wrap);
    container.scrollTop = container.scrollHeight;
  }

  // ── Init ──
  function init() {
    injectStyles();
    createLauncher();
    createPanel();
    loadConfig();
    // Defer visitor tracking by ~2.5 s. The page-view + heartbeat
    // pings are observability calls — admin uses them to see who is
    // currently online — and they don't render anything visible.
    // Firing them at boot time competes with the /config request
    // for connection budget (Lighthouse flagged this as a 2.9 s
    // critical-path tax). Delaying past the host page's LCP lets
    // the customer site finish painting first.
    setTimeout(startVisitorTracking, 2500);
  }

  // ── Visitor tracking ──
  // Sends heartbeat every 60s so admin sees online/offline status, and a
  // page-view ping on initial load + each pushState/popstate so the admin
  // visitor detail panel can show the visitor's navigation path.
  function getVisitorCookie() {
    var name = 'htchat_vid=';
    var parts = document.cookie.split(';');
    for (var i = 0; i < parts.length; i++) {
      var c = parts[i].trim();
      if (c.indexOf(name) === 0) return c.substring(name.length);
    }
    var id = 'v_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
    document.cookie = name + id + ';path=/;max-age=' + (60 * 60 * 24 * 365);
    return id;
  }

  function trackHeartbeat() {
    fetch(API + '/heartbeat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitor_cookie: getVisitorCookie() }),
    }).catch(function () {});
  }

  function trackPageView() {
    fetch(API + '/page-view', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({
        visitor_cookie: getVisitorCookie(),
        session_id: sessionId,
        url: location.href,
        title: document.title,
        referrer: document.referrer || null,
      }, marketingPayload())),
    }).catch(function () {});
  }

  function startVisitorTracking() {
    trackPageView();
    trackHeartbeat();
    setInterval(trackHeartbeat, 60000);
    // Hook SPA navigation
    var lastUrl = location.href;
    var checkUrl = function () {
      if (location.href !== lastUrl) { lastUrl = location.href; trackPageView(); }
    };
    window.addEventListener('popstate', checkUrl);
    var origPush = history.pushState;
    history.pushState = function () { origPush.apply(this, arguments); setTimeout(checkUrl, 0); };
  }

  function injectStyles() {
    var style = document.createElement('style');
    if (styleNonce) {
      // Both spellings on purpose: the IDL attribute is what the CSP check
      // reads, and browsers strip the content attribute from the DOM after
      // parsing, so setting only one of the two is a coin flip across engines.
      style.setAttribute('nonce', styleNonce);
      style.nonce = styleNonce;
    }
    style.textContent = STYLES;
    document.head.appendChild(style);
  }

  function getColor() {
    return (widgetConfig && widgetConfig.primary_color) || cfg.color || '#c9a84c';
  }

  function getPosition() {
    var pos = (widgetConfig && widgetConfig.position) || 'bottom-right';
    return pos === 'bottom-left'
      ? { bottom: '20px', left: '20px', right: 'auto' }
      : { bottom: '20px', right: '20px', left: 'auto' };
  }

  // ── Launcher ──
  function createLauncher() {
    var btn = document.createElement('button');
    btn.id = 'htchat-launcher';
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Open chat with us');
    btn.title = 'Chat with us';
    btn.innerHTML = ICONS.chat + '<span class="htchat-pulse" aria-hidden="true"></span>';
    btn.onclick = function () {
      // User opening the launcher is an interaction. Automatic popups never report one.
      if (!isOpen) { try { reportWidgetAnalytics('contact_click'); } catch (_) {} }
      togglePanel();
    };
    document.body.appendChild(btn);
    applyPosition(btn);
  }

  function applyPosition(el) {
    var pos = getPosition();
    el.style.bottom = pos.bottom;
    el.style.left = pos.left;
    el.style.right = pos.right;
  }

  // The launcher is display:none for the whole time the panel is open, so the
  // panel takes the launcher's own corner offset instead of reserving a strip
  // of empty page above a button that is not there. transform-origin points at
  // the same corner, so the panel scales out of the button rather than
  // appearing from its own centre.
  function applyPanelPosition(panel) {
    var pos = getPosition();
    panel.style.bottom = pos.bottom;
    panel.style.left = pos.left === 'auto' ? 'auto' : pos.left;
    panel.style.right = pos.right === 'auto' ? 'auto' : pos.right;
    panel.style.transformOrigin = pos.left === 'auto' ? 'bottom right' : 'bottom left';
  }

  function shadeHex(hex, pct) {
    var num = parseInt((hex || '#c9a84c').replace('#', ''), 16);
    var r = Math.min(255, Math.max(0, (num >> 16) + Math.round(pct * 2.55)));
    var g = Math.min(255, Math.max(0, ((num >> 8) & 0xff) + Math.round(pct * 2.55)));
    var b = Math.min(255, Math.max(0, (num & 0xff) + Math.round(pct * 2.55)));
    return '#' + [r, g, b].map(function (v) { return ('0' + v.toString(16)).slice(-2); }).join('');
  }

  function applyColor() {
    var color = getColor();
    var c = widgetConfig || {};
    var launcher = document.getElementById('htchat-launcher');
    if (launcher) {
      launcher.style.background = color;
      var preset = (widgetConfig && widgetConfig.window_style) || 'panel';
      var iconName = c.launcher_icon || 'chat';
      var pulse = launcher.querySelector('.htchat-pulse');
      var pulseHtml = pulse ? pulse.outerHTML : '<span class="htchat-pulse"></span>';
      if (preset === 'minimal') {
        // Pill launcher: CSS handles shape/size, JS adds "Chat" label
        launcher.innerHTML = (ICONS[iconName] || ICONS.chat) +
          '<span style="font-size:13px;font-weight:600;color:white;white-space:nowrap;letter-spacing:0.01em">Chat</span>' +
          pulseHtml;
      } else {
        // Normal launcher: apply size + shape + icon
        var sz = (c.launcher_size || 56) + 'px';
        launcher.style.width = sz;
        launcher.style.height = sz;
        var shape = c.launcher_shape || 'circle';
        launcher.style.borderRadius = shape === 'circle' ? '50%'
          : shape === 'pill' ? (c.launcher_size || 56) / 2 + 'px'
          : shape === 'rounded-square' ? '16px' : '8px';
        if (ICONS[iconName]) {
          launcher.innerHTML = ICONS[iconName] + pulseHtml;
        }
      }
    }
    var header = document.getElementById('htchat-header');
    if (header) {
      if (c.header_style === 'gradient') {
        var gradEnd = c.header_gradient_end || shadeHex(color, -30);
        header.style.background = 'linear-gradient(135deg, ' + color + ', ' + gradEnd + ')';
      } else {
        header.style.background = color;
      }
      header.style.color = c.header_text_color || '#ffffff';
    }
    var panel = document.getElementById('htchat-panel');
    if (panel) {
      panel.style.borderRadius = (c.border_radius ?? 16) + 'px';
      if (c.chat_bg_color) panel.style.background = c.chat_bg_color;
    }
    var msgs = document.getElementById('htchat-messages');
    if (msgs && c.chat_bg_color) msgs.style.background = c.chat_bg_color;
    var sendBtn = document.getElementById('htchat-send-btn');
    if (sendBtn) sendBtn.style.background = color;
    var inputArea = document.getElementById('htchat-input-area');
    if (inputArea && c.chat_bg_color) inputArea.style.background = c.chat_bg_color;
    // Apply configurable copy
    var headerInfo = document.getElementById('htchat-header-info');
    var statusVal = (c.agent_status || 'online'); // shared with avatar pip below
    if (headerInfo) {
      var ht = c.header_title || c.company_name || 'AI Assistant';
      // Only show subtitle if the admin explicitly configured one. Avoids the
      // default "Ask me anything" cruft on a brand-new widget and keeps the
      // header visually compact — just the company name.
      var hs = (c.header_subtitle || '').trim();
      var html = '<h3>' + escapeHtml(ht) + '</h3>';
      if (hs) {
        var statusColor = statusVal === 'online' ? '#10b981' : statusVal === 'away' ? '#f59e0b' : '#9ca3af';
        html += '<p><span class="htchat-status-dot" style="display:inline-block;width:7px;height:7px;border-radius:50%;background:' + statusColor + ';flex-shrink:0;box-shadow:0 0 0 2px rgba(255,255,255,0.18)"></span>' +
          escapeHtml(hs) + '</p>';
      }
      headerInfo.innerHTML = html;
    }
    // Configurable assistant avatar in header. Fallback chain:
    //   1. configured assistant_avatar image
    //   2. on load error → company name initial (so "Forrest Glamp" gets a
    //      bold "F" instead of a generic sparkles icon barely visible against
    //      the header color)
    //   3. configured but no name available → sparkles SVG
    var headerAvatar = document.getElementById('htchat-header-avatar');
    var titleForInitial = ((c.header_title || c.company_name || '') + '').trim();
    var initialChar = titleForInitial ? titleForInitial.charAt(0).toUpperCase() : '';
    var initialFallback = initialChar
      ? '<span style="font-weight:700;font-size:17px;color:#ffffff;line-height:1;letter-spacing:-0.02em">' + escapeHtml(initialChar) + '</span>'
      : ICONS.sparkles;
    if (headerAvatar) {
      if (c.assistant_avatar) {
        var avatarImg = document.createElement('img');
        avatarImg.src = c.assistant_avatar;
        avatarImg.alt = '';
        avatarImg.style.cssText = 'width:100%;height:100%;border-radius:50%;object-fit:cover';
        avatarImg.onerror = function () { headerAvatar.innerHTML = initialFallback; };
        headerAvatar.innerHTML = '';
        headerAvatar.appendChild(avatarImg);
      } else {
        headerAvatar.innerHTML = initialFallback;
      }
    }
    // Avatar-corner online status pip — only renders alongside a subtitle so
    // the chat header doesn't look broken on a widget with no live agent.
    var avatarWrap = document.getElementById('htchat-header-avatar-wrap');
    if (avatarWrap) {
      var existingPip = document.getElementById('htchat-header-avatar-pip');
      var hasSubtitle = ((c.header_subtitle || '').trim() !== '');
      if (hasSubtitle) {
        if (!existingPip) {
          var pip = document.createElement('div');
          pip.id = 'htchat-header-avatar-pip';
          avatarWrap.appendChild(pip);
        }
        var pipEl = document.getElementById('htchat-header-avatar-pip');
        if (pipEl) {
          pipEl.style.background = statusVal === 'online' ? '#10b981'
            : statusVal === 'away' ? '#f59e0b'
            : '#9ca3af';
        }
      } else if (existingPip) {
        existingPip.remove();
      }
    }
    var inputEl2 = document.getElementById('htchat-input');
    if (inputEl2 && c.input_placeholder) inputEl2.placeholder = c.input_placeholder;
    // Configurable input hint
    var hintEl = document.getElementById('htchat-input-hint');
    if (hintEl && !isListening) {
      hintEl.innerHTML = '<span>' + escapeHtml(c.input_hint_text || T.hint) + '</span>';
    }
    // "Talk to a person" — hands the visitor to WhatsApp.
    //
    // Shown purely on the presence of a number: there is no separate enable
    // toggle, because "enabled with no number" is a state that only exists to
    // be got wrong. Before this the only route to a human was the AI noticing
    // intent in the message text against an English-only phrase list, so a
    // visitor writing in any other language had no way out of the bot.
    var handoffBtn = document.getElementById('htchat-handoff-btn');
    if (handoffBtn) {
      if (c.handoff_whatsapp) {
        handoffBtn.style.display = '';
        handoffBtn.title = T.talkToPerson;
        handoffBtn.setAttribute('aria-label', T.talkToPerson);
        handoffBtn.onclick = function () {
          // The server already reduced this to wa.me-safe digits; strip again
          // so a stale cached config can never produce a malformed URL.
          var num = String(c.handoff_whatsapp).replace(/[^0-9]/g, '');
          if (!num) return;
          var a = document.createElement('a');
          a.href = 'https://wa.me/' + num + '?text=' + encodeURIComponent(T.handoffIntro);
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          document.body.appendChild(a);
          a.click();
          a.remove();
        };
      } else {
        handoffBtn.style.display = 'none';
      }
    }
    // Branding
    var branding = document.getElementById('htchat-branding');
    if (branding) {
      if (c.show_branding === false) {
        branding.style.display = 'none';
      } else {
        branding.style.display = '';
        branding.innerHTML = escapeHtml(c.branding_text || T.branding);
      }
    }
    // Font family. Skipped entirely in nonce mode: those pages name no font
    // host in style-src, so this <link> is refused and only fills the console
    // with errors. They carry their own self-hosted typography, and the widget
    // inherits it through font-family: inherit rather than fetching a second.
    if (!styleNonce && c.font_family && c.font_family !== 'system-ui') {
      var fontLink = document.getElementById('htchat-font');
      if (!fontLink) {
        fontLink = document.createElement('link');
        fontLink.id = 'htchat-font';
        fontLink.rel = 'stylesheet';
        document.head.appendChild(fontLink);
      }
      fontLink.href = 'https://fonts.googleapis.com/css2?family=' + encodeURIComponent(c.font_family) + ':wght@400;500;600&display=swap';
      var root = document.getElementById('htchat-widget');
      if (root) root.style.fontFamily = "'" + c.font_family + "', system-ui, sans-serif";
    }
  }

  function applyBubbleStyles() {
    var c = widgetConfig || {};
    // .htchat-msg-bot / .htchat-msg-user are not classes this widget ever
    // applies — messages carry `htchat-msg assistant` and `htchat-msg user`.
    // Both selectors matched nothing, so changing bubble colours in the admin
    // did not repaint the messages already on screen.
    document.querySelectorAll('.htchat-msg.assistant .htchat-msg-bubble').forEach(function (el) {
      el.style.background = c.bot_bubble_color || '#f3f4f6';
      el.style.color = c.bot_bubble_text || '#1f2937';
    });
    document.querySelectorAll('.htchat-msg.user .htchat-msg-bubble').forEach(function (el) {
      el.style.background = c.user_bubble_color || c.primary_color || '#c9a84c';
      el.style.color = c.user_bubble_text || '#ffffff';
    });
  }

  // ── Panel ──
  function createPanel() {
    var panel = document.createElement('div');
    panel.id = 'htchat-panel';
    panel.className = 'hidden';

    // Position
    applyPanelPosition(panel);

    panel.innerHTML = '\
      <div id="htchat-header">\
        <div id="htchat-header-left">\
          <div id="htchat-header-avatar-wrap">\
            <div id="htchat-header-avatar">' + ICONS.sparkles + '</div>\
          </div>\
          <div id="htchat-header-info"><h3>AI Assistant</h3></div>\
        </div>\
        <div id="htchat-header-actions">\
          <button id="htchat-handoff-btn" title="" style="display:none">' + ICONS.whatsapp + '</button>\
          <button id="htchat-voice-call-btn" title="Voice call" style="display:none">' + ICONS.phone + '</button>\
          <button id="htchat-close-btn">' + ICONS.close + '</button>\
        </div>\
      </div>\
      <div id="htchat-messages"></div>\
      <div id="htchat-input-area">\
        <div id="htchat-input-row">\
          ' + (hasSTT ? '<button id="htchat-mic-btn" title="Voice input">' + ICONS.mic + '</button>' : '') + '\
          <textarea id="htchat-input" placeholder="' + T.placeholder + '" rows="1"></textarea>\
          <button id="htchat-send-btn" disabled>' + ICONS.send + '</button>\
        </div>\
        <div id="htchat-input-hint"><span>' + T.hint + '</span></div>\
      </div>\
      <div id="htchat-branding" style="text-align:center;font-size:10px;padding:6px 0;color:#9ca3af;border-top:1px solid rgba(0,0,0,0.05)">' + T.branding + '</div>\
    ';

    document.body.appendChild(panel);
    applyColor();

    // Events
    document.getElementById('htchat-close-btn').onclick = togglePanel;
    document.getElementById('htchat-send-btn').onclick = function () { sendMessage(); };
    bindSuggestionClicks();
    var inputEl = document.getElementById('htchat-input');
    inputEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
    });
    inputEl.addEventListener('input', function () {
      document.getElementById('htchat-send-btn').disabled = !inputEl.value.trim() || isLoading;
      sendVisitorTyping();
    });

    if (hasSTT) {
      document.getElementById('htchat-mic-btn').onclick = toggleListening;
    }
    document.getElementById('htchat-voice-call-btn').onclick = toggleVoiceCall;

    renderMessages();
  }

  function togglePanel() {
    isOpen = !isOpen;
    var panel = document.getElementById('htchat-panel');
    var launcher = document.getElementById('htchat-launcher');
    if (isOpen) {
      panel.classList.remove('hidden');
      launcher.style.display = 'none';
      initSession();
      setTimeout(function () { document.getElementById('htchat-input').focus(); }, 100);
      startPolling();
      scheduleLeadCapture();
    } else {
      panel.classList.add('hidden');
      launcher.style.display = 'flex';
      stopSpeaking();
      stopPolling();
    }
  }

  // ── Polling for agent/system replies ──
  // The visitor's widget has no other way to find out that an agent has typed
  // a reply from the inbox (we don't ship websockets). Poll on a short interval
  // while the panel is open and append any new messages whose id we haven't
  // seen yet. Idempotent thanks to lastMessageId.
  function startPolling() {
    if (pollTimer) return;
    var run = function () {
      if (!sessionId) return;
      fetch(API + '/poll?session_id=' + encodeURIComponent(sessionId) + '&since_id=' + lastMessageId)
        .then(function (r) { return r.json(); })
        .then(function (data) {
          if (!data || !Array.isArray(data.messages)) return;
          var changed = false;
          data.messages.forEach(function (m) {
            if (m.id > lastMessageId) lastMessageId = m.id;
            // Skip ai messages we already appended locally from sendMessage's
            // inline response to prevent duplicates.
            if (renderedAiIds[m.id]) return;
            if (m.sender_type === 'ai' || m.sender_type === 'agent') {
              renderedAiIds[m.id] = true;
              messages.push({
                role: 'assistant',
                content: m.content,
                sender_type: m.sender_type,
                attachment_url: m.attachment_url || null,
                attachment_type: m.attachment_type || null,
              });
              changed = true;
            } else if (m.sender_type === 'system') {
              messages.push({ role: 'system', content: m.content });
              changed = true;
            }
          });
          var prevAgent = activeAgent;
          if (data.active_agent) {
            activeAgent = data.active_agent;
          } else {
            activeAgent = null;
          }
          var prevTyping = agentTyping;
          agentTyping = !!data.agent_typing;
          // Reflect the live agent identity in the panel header so the
          // visitor sees a real name instead of "Hotel Assistant" once a
          // human takes over.
          var agentChanged = JSON.stringify(prevAgent) !== JSON.stringify(activeAgent);
          if (agentChanged) updateHeaderForAgent();
          // Rating prompt — once the conversation is resolved by an agent,
          // surface a star rating CTA inside the message stream. Only show
          // it once per session.
          if (data.prompt_rating && !ratingPrompted && !ratingSubmitted) {
            ratingPrompted = true;
            messages.push({ role: 'system', kind: 'rating', content: '' });
            changed = true;
          }
          if (changed || prevTyping !== agentTyping) {
            renderMessages();
          }
        })
        .catch(function () {});
    };
    // Run immediately so the first agent reply lands fast, then on interval.
    run();
    pollTimer = setInterval(run, POLL_INTERVAL_MS);
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  // Swap the panel header's name + avatar to reflect the active human agent
  // (or revert to the configured assistant when no human is taking over).
  function updateHeaderForAgent() {
    var info = document.getElementById('htchat-header-info');
    if (!info) return;
    var h3 = info.querySelector('h3');
    var sub = info.querySelector('p');
    if (activeAgent && activeAgent.name) {
      if (h3) h3.textContent = activeAgent.name;
      if (sub) sub.textContent = 'Live agent';
    } else if (widgetConfig) {
      if (h3) h3.textContent = widgetConfig.company_name || widgetConfig.assistant_name || 'Assistant';
      if (sub) sub.textContent = (widgetConfig.agent_status === 'online') ? 'Online' : (widgetConfig.header_subtitle || '');
    }
    // Avatar swap. Falls back to the company-name initial when neither the
    // active agent nor the assistant has a usable image. border-radius is
    // 50% so the image fills the new circular avatar; the old 10px corner
    // bled rectangles when an image was set.
    var avatarBox = document.getElementById('htchat-header-avatar');
    if (avatarBox) {
      var titleForInit = ((widgetConfig && (widgetConfig.header_title || widgetConfig.company_name)) || '').trim();
      var initChar = titleForInit ? titleForInit.charAt(0).toUpperCase() : '';
      var fallbackHtml = initChar
        ? '<span style="font-weight:700;font-size:17px;color:#ffffff;line-height:1;letter-spacing:-0.02em">' + escapeHtml(initChar) + '</span>'
        : ICONS.sparkles;

      var src = (activeAgent && activeAgent.avatar)
        || (widgetConfig && widgetConfig.assistant_avatar)
        || null;

      if (src) {
        var img = document.createElement('img');
        img.src = src;
        img.alt = '';
        img.style.cssText = 'width:100%;height:100%;border-radius:50%;object-fit:cover';
        // Programmatic onerror avoids the brittle JSON-double-escape pattern
        // we used to need for inline onerror. If the image fails to load,
        // swap in the branded initial / sparkles fallback.
        img.onerror = function () { avatarBox.innerHTML = fallbackHtml; };
        avatarBox.innerHTML = '';
        avatarBox.appendChild(img);
      } else {
        avatarBox.innerHTML = fallbackHtml;
      }
    }
  }

  function submitRating(rating) {
    if (!sessionId || ratingSubmitted) return;
    ratingSubmitted = true;
    fetch(API + '/rate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: sessionId, rating: rating }),
    }).catch(function () {});
    // Replace the rating prompt with a thanks bubble.
    for (var i = messages.length - 1; i >= 0; i--) {
      if (messages[i].kind === 'rating') {
        messages[i] = { role: 'system', content: T.thanksRating };
        break;
      }
    }
    renderMessages();
  }

  // Throttled "I am typing" ping. We don't want to hit the server on every
  // keystroke, so this only fires at most once per ~2 seconds. The server
  // sets a 5s window so it stays "warm" between pings.
  function sendVisitorTyping() {
    if (!sessionId) return;
    var now = Date.now();
    if (now - lastTypingPingAt < 2000) return;
    lastTypingPingAt = now;
    fetch(API + '/typing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: sessionId, typing: true }),
    }).catch(function () {});
  }

  // ── Config ──
  function loadConfig() {
    fetch(API + '/config').then(function (r) { return r.json(); }).then(function (data) {
      widgetConfig = data;
      applyColor();
      applyBubbleStyles();
      // Re-apply position with config
      var launcher = document.getElementById('htchat-launcher');
      if (launcher) applyPosition(launcher);
      var panel = document.getElementById('htchat-panel');
      var launcherEl = document.getElementById('htchat-launcher');
      if (panel) applyPanelPosition(panel);
      // Apply widget preset classes to panel + launcher
      var preset = data.window_style || 'panel';
      var presetClassMap = { classic: 'htchat-classic', popup: 'htchat-popup', bubble: 'htchat-bubble', minimal: 'htchat-minimal' };
      var allPresetClasses = ['htchat-classic', 'htchat-popup', 'htchat-bubble', 'htchat-minimal'];
      allPresetClasses.forEach(function (cls) {
        if (panel) panel.classList.remove(cls);
        if (launcherEl) launcherEl.classList.remove(cls);
      });
      var activePresetClass = presetClassMap[preset];
      if (activePresetClass) {
        if (panel) panel.classList.add(activePresetClass);
        if (launcherEl) launcherEl.classList.add(activePresetClass);
      }
      // Apply premium template class (onyx_gold, midnight_glass, etc.) — these
      // layer on top of window_style to deliver the luxury look the admin
      // picked from the template gallery.
      var tplAll = ['htchat-tpl-classic', 'htchat-tpl-onyx_gold', 'htchat-tpl-ivory_minimal',
        'htchat-tpl-emerald_suite', 'htchat-tpl-midnight_glass', 'htchat-tpl-boutique_rose',
        'htchat-tpl-coastal_breeze', 'htchat-tpl-concierge'];
      tplAll.forEach(function (cls) {
        if (panel) panel.classList.remove(cls);
        if (launcherEl) launcherEl.classList.remove(cls);
      });
      var tpl = data.widget_template || 'classic';
      var tplClass = 'htchat-tpl-' + tpl;
      if (panel) panel.classList.add(tplClass);
      if (launcherEl) launcherEl.classList.add(tplClass);
      // Apply launcher animation class
      var allAnimClasses = ['htchat-anim-pulse', 'htchat-anim-ring', 'htchat-anim-bounce', 'htchat-anim-shake'];
      allAnimClasses.forEach(function (cls) { if (launcherEl) launcherEl.classList.remove(cls); });
      var animMap = { pulse: 'htchat-anim-pulse', ring: 'htchat-anim-ring', bounce: 'htchat-anim-bounce', shake: 'htchat-anim-shake' };
      var animClass = animMap[data.launcher_animation];
      if (animClass && launcherEl) launcherEl.classList.add(animClass);
      if (data.company_name) {
        var h3 = document.querySelector('#htchat-header-info h3');
        if (h3) h3.textContent = data.company_name;
      }
      // Always re-render after config loads so the welcome screen picks up
      // configured welcome_title, welcome_subtitle, and suggestions.
      renderMessages();
      // If we're outside business hours, prepend a sticky offline notice and
      // dim the launcher pulse so visitors know nobody's listening live.
      if (data.is_open === false) {
        var offline = data.offline_message || T.offline;
        if (messages.length === 0 || messages[0].kind !== 'offline') {
          messages.unshift({ role: 'system', kind: 'offline', content: offline });
        }
        var pulse = document.querySelector('#htchat-launcher .htchat-pulse');
        if (pulse) pulse.style.background = '#9ca3af';
        renderMessages();
      }
      // Show voice call button if enabled
      if (data.voice_enabled) {
        var vcBtn = document.getElementById('htchat-voice-call-btn');
        if (vcBtn) vcBtn.style.display = 'flex';
      }
      // Load popup rules. The /config response now embeds them
      // inline (saves a 2.7 s round-trip on cold loads). Fall back
      // to the standalone /popup-rules endpoint only if the inline
      // payload is missing (older proxies / caches).
      if (Array.isArray(data.popup_rules)) {
        if (!popupShown) {
          popupRules = data.popup_rules;
          if (popupRules.length > 0) startPopupEngine();
        }
      } else {
        loadPopupRules();
      }
    }).catch(function () {});
  }

  function initSession() {
    fetch(API + '/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({
        session_id: sessionId || null,
        visitor_cookie: getVisitorCookie(),
        page_url: location.href,
        page_title: document.title,
      }, marketingPayload())),
    })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (!data || !data.session_id) return;
        sessionId = data.session_id;
        try { localStorage.setItem(STORAGE_KEY, sessionId); } catch (e) {}
        // Rehydrate existing conversation history so refreshing the page
        // or re-opening the panel keeps the full thread visible.
        if (Array.isArray(data.messages) && data.messages.length > 0) {
          messages = data.messages.map(function (m) {
            if (m.id && m.id > lastMessageId) lastMessageId = m.id;
            return {
              role: m.sender_type === 'visitor' ? 'user'
                  : (m.sender_type === 'agent' || m.sender_type === 'ai') ? 'assistant'
                  : 'system',
              content: m.content || '',
              attachment_url: m.attachment_url || null,
              attachment_type: m.attachment_type || null,
            };
          });
          renderMessages();
        }
      })
      .catch(function () {});
  }

  // ── Messages ──
  function renderMessages() {
    var container = document.getElementById('htchat-messages');
    if (!container) return;

    // GDPR consent gate — block the chat UI behind a consent checkbox until
    // the visitor explicitly accepts. We render this anywhere in the lifecycle
    // (with or without prior messages) so re-opening the panel still gates.
    if (widgetConfig && widgetConfig.gdpr_consent_required && !gdprAccepted) {
      var consentText = widgetConfig.gdpr_consent_text || T.consentText;
      container.innerHTML = '<div class="htchat-welcome">' +
        '<div class="htchat-welcome-icon" style="background:' + getColor() + '22;color:' + getColor() + '">' + ICONS.sparkles + '</div>' +
        '<h3>' + escapeHtml(T.consentTitle) + '</h3>' +
        '<p style="font-size:12px;line-height:1.5">' + escapeHtml(consentText) + '</p>' +
        '<button id="htchat-consent-btn" style="margin-top:10px;background:' + getColor() + ';color:white;border:none;padding:10px 18px;border-radius:8px;font-size:13px;cursor:pointer;font-weight:500">' + escapeHtml(T.consentBtn) + '</button>' +
        '</div>';
      var btn = document.getElementById('htchat-consent-btn');
      if (btn) btn.onclick = function () {
        gdprAccepted = true;
        try { localStorage.setItem('htchat_gdpr_ok', '1'); } catch (e) {}
        renderMessages();
      };
      return;
    }

    if (messages.length === 0) {
      var wc = widgetConfig || {};
      var welcomeTitle = wc.welcome_title || wc.welcome_message || T.welcome;
      var welcomeSub = wc.welcome_subtitle || T.subtitle;
      var showSug = wc.show_suggestions !== false;
      var defaultSug = ['What services do you offer?', 'I want to check my booking', 'Tell me about loyalty rewards'];
      var rawSug = Array.isArray(wc.suggestions) && wc.suggestions.length ? wc.suggestions : defaultSug;
      var suggestions = rawSug.filter(function (s) { return s && String(s).trim(); });
      container.innerHTML = '\
        <div class="htchat-welcome">\
          <div class="htchat-welcome-icon" style="background:' + getColor() + '22;color:' + getColor() + '">' + ICONS.sparkles + '</div>\
          <h3>' + escapeHtml(welcomeTitle) + '</h3>\
          <p>' + escapeHtml(welcomeSub) + '</p>' +
          (hasSTT ? '<p class="htchat-welcome-hint" style="color:' + getColor() + '">' + escapeHtml(T.voiceHint) + '</p>' : '') +
          (showSug && suggestions.length ? '<div class="htchat-suggestions">' +
            suggestions.map(function (s) {
              // The suggestion is carried in a data attribute and dispatched by
              // the delegated handler installed in bindSuggestionClicks().
              // It used to be interpolated into an inline onclick JS string
              // delimited by single quotes, which broke on any apostrophe —
              // "What's on the menu?" silently did nothing when clicked — and
              // was an injection sink for anything that reached `suggestions`.
              return '<button type="button" class="htchat-suggestion" data-htchat-suggestion="' + escapeHtml(s) + '">' + escapeHtml(s) + '</button>';
            }).join('') +
          '</div>' : '') +
        '</div>';
      return;
    }

    var c = widgetConfig || {};
    container.innerHTML = messages.map(function (m, idx) {
      // Special "rating" system bubble — interactive 5-star prompt.
      if (m.role === 'system' && m.kind === 'rating') {
        var stars = '';
        for (var i = 1; i <= 5; i++) {
          stars += '<button data-rating="' + i + '" style="background:none;border:none;cursor:pointer;font-size:20px;padding:0 2px;color:#f59e0b">★</button>';
        }
        return '<div class="htchat-msg assistant"><div class="htchat-msg-bubble" style="background:' + (c.bot_bubble_color || '#f3f4f6') + ';color:' + (c.bot_bubble_text || '#1f2937') + '">' +
          // The admin's own wording when they set one — rating_prompt_text was
          // editable in settings but never left the database.
          '<div style="font-size:12px;margin-bottom:6px">' + escapeHtml(c.rating_prompt_text || T.ratingHow) + '</div>' +
          '<div data-rating-stars="' + idx + '">' + stars + '</div>' +
          '</div></div>';
      }
      var bubbleStyle = '';
      if (m.role === 'user') {
        bubbleStyle = 'background:' + (c.user_bubble_color || getColor()) + ';color:' + (c.user_bubble_text || '#ffffff');
      } else {
        bubbleStyle = 'background:' + (c.bot_bubble_color || '#f3f4f6') + ';color:' + (c.bot_bubble_text || '#1f2937') + ';border:none';
      }
      var attachmentHtml = '';
      if (m.attachment_url) {
        var url = (m.attachment_url.indexOf('http') === 0) ? m.attachment_url : (API.replace(/\/api\/v1\/widget\/[^/]+$/, '') + m.attachment_url);
        if (m.attachment_type === 'image') {
          attachmentHtml = '<div style="margin-top:6px"><a href="' + escapeHtml(url) + '" target="_blank" rel="noopener"><img src="' + escapeHtml(url) + '" style="max-width:100%;max-height:200px;border-radius:8px;display:block" /></a></div>';
        } else {
          attachmentHtml = '<div style="margin-top:6px"><a href="' + escapeHtml(url) + '" target="_blank" rel="noopener" style="color:inherit;text-decoration:underline;font-size:12px;word-break:break-word;overflow-wrap:anywhere">📎 ' + escapeHtml(m.content || 'Download file') + '</a></div>';
        }
      }
      // Structured-reply addons — action buttons (tel/mail/sms/WA/url)
      // and follow-up chips. Both render outside the bubble so they
      // visually feel like UI affordances rather than part of the text.
      var actionsHtml = '';
      if (m.role === 'assistant' && Array.isArray(m.actions) && m.actions.length) {
        actionsHtml = '<div class="htchat-actions">' + m.actions.map(function (a, ai) {
          // Channel-specific icons for cleaner visual scan.  url-type
          // gets the external-link glyph; the rest reuse purpose-built
          // SVGs so emoji rendering quirks across OS/browsers are gone.
          var icon = a.type === 'call' ? ICONS.phone
            : a.type === 'whatsapp' ? ICONS.whatsapp
            : a.type === 'email' ? ICONS.message
            : a.type === 'sms' ? ICONS.message
            : ICONS.external;
          var label = escapeHtml(a.label || a.value || a.type || 'Open');
          return '<button class="htchat-action htchat-action-' + a.type + '" data-msg="' + idx + '" data-action="' + ai + '" type="button">' +
            icon +
            '<span>' + label + '</span>' +
            '</button>';
        }).join('') + '</div>';
      }
      var followHtml = '';
      if (m.role === 'assistant' && Array.isArray(m.follow_ups) && m.follow_ups.length) {
        followHtml = '<div class="htchat-followups">' + m.follow_ups.map(function (f, fi) {
          return '<button class="htchat-followup" data-msg="' + idx + '" data-follow="' + fi + '" type="button">' +
            escapeHtml(f.label || f.prompt || '') +
            '</button>';
        }).join('') + '</div>';
      }
      // Wrap bubble + extras in a column container so the action chips
      // and follow-up pills stack BELOW the bubble. Without this, the
      // outer .htchat-msg flex-row layout pushed them to the right of
      // the bubble as siblings — they ended up looking like big stacked
      // cards next to the message.
      return '<div class="htchat-msg ' + m.role + '"><div class="htchat-msg-col">' +
        '<div class="htchat-msg-bubble" style="' + bubbleStyle + '">' + (m.attachment_url ? '' : formatText(m.content)) + attachmentHtml + '</div>' +
        actionsHtml + followHtml +
        '</div></div>';
    }).join('');

    // Wire star clicks to submitRating.
    container.querySelectorAll('[data-rating-stars] button').forEach(function (btn) {
      btn.onclick = function () {
        var r = parseInt(btn.getAttribute('data-rating'), 10);
        if (r) submitRating(r);
      };
    });

    // Wire follow-up chips: clicking one fires the prompt as if the
    // visitor typed it. Disable while a request is already in-flight
    // so a fast click can't double-send.
    container.querySelectorAll('.htchat-followup[data-msg]').forEach(function (btn) {
      btn.onclick = function () {
        if (isLoading) return;
        var mi = parseInt(btn.getAttribute('data-msg'), 10);
        var fi = parseInt(btn.getAttribute('data-follow'), 10);
        var src = messages[mi];
        if (!src || !Array.isArray(src.follow_ups)) return;
        var entry = src.follow_ups[fi];
        if (!entry || !entry.prompt) return;
        sendMessage(entry.prompt);
      };
    });

    // Wire action buttons: open the contact channel based on type.
    // Phone-shaped values are normalised to digits-only (with leading
    // + preserved) because tel:, sms:, and wa.me all reject spaces /
    // parentheses / dashes.
    container.querySelectorAll('.htchat-action[data-msg]').forEach(function (btn) {
      btn.onclick = function () {
        var mi = parseInt(btn.getAttribute('data-msg'), 10);
        var ai = parseInt(btn.getAttribute('data-action'), 10);
        var src = messages[mi];
        if (!src || !Array.isArray(src.actions)) return;
        var act = src.actions[ai];
        if (!act || !act.value) return;
        var v = String(act.value).trim();
        var href = v;
        var external = false;
        if (act.type === 'call') {
          href = 'tel:' + v.replace(/[^\d+]/g, '');
        } else if (act.type === 'sms') {
          href = 'sms:' + v.replace(/[^\d+]/g, '');
        } else if (act.type === 'whatsapp') {
          href = 'https://wa.me/' + v.replace(/[^\d+]/g, '').replace(/^\+/, '');
          external = true;
        } else if (act.type === 'email') {
          href = 'mailto:' + v;
        } else if (act.type === 'url') {
          if (!/^https?:\/\//i.test(v)) href = 'https://' + v;
          external = true;
        }
        var a = document.createElement('a');
        a.href = href;
        if (external) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
        document.body.appendChild(a);
        a.click();
        a.remove();
      };
    });

    // Wire room card clicks to open booking URL.
    container.querySelectorAll('.htchat-room-card[data-book-url]').forEach(function (card) {
      var url = card.getAttribute('data-book-url');
      card.style.cursor = 'pointer';
      card.onclick = function () { window.open(url, '_blank'); };
      var btn = card.querySelector('.htchat-room-card-book');
      if (btn) btn.onclick = function (e) { e.stopPropagation(); window.open(url, '_blank'); };
    });

    // Wire service card clicks — send a prefilled "I'd like to book X" message.
    container.querySelectorAll('.htchat-service-card[data-service-name]').forEach(function (card) {
      var name = card.getAttribute('data-service-name');
      card.onclick = function () {
        if (!name || isLoading) return;
        sendMessage("I'd like to book " + name);
      };
    });

    // Wire booking confirm card buttons — POST to /book-service with card payload.
    container.querySelectorAll('.htchat-confirm-card[data-confirm-payload]').forEach(function (card) {
      if (card.classList.contains('done') || card.classList.contains('error')) return;
      var raw = card.getAttribute('data-confirm-payload');
      var payload = null;
      try { payload = JSON.parse(decodeURIComponent(raw)); } catch (e) { return; }
      var goBtn = card.querySelector('[data-confirm-go]');
      var cancelBtn = card.querySelector('[data-confirm-cancel]');
      var statusEl = card.querySelector('[data-confirm-status]');

      if (cancelBtn) cancelBtn.onclick = function () {
        card.classList.add('error');
        if (statusEl) { statusEl.style.display = 'block'; statusEl.textContent = 'Cancelled.'; }
        if (goBtn) goBtn.disabled = true;
        if (cancelBtn) cancelBtn.disabled = true;
      };

      if (goBtn) goBtn.onclick = function () {
        if (goBtn.disabled) return;
        goBtn.disabled = true;
        if (cancelBtn) cancelBtn.disabled = true;
        if (statusEl) { statusEl.style.display = 'block'; statusEl.textContent = 'Booking…'; }

        fetch(API + '/book-service', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            session_id: sessionId,
            service_id: payload.service_id,
            service_master_id: payload.service_master_id || null,
            start_at: payload.start_at,
            customer_name: payload.customer_name,
            customer_email: payload.customer_email,
            customer_phone: payload.customer_phone || null,
            customer_notes: payload.customer_notes || payload.notes || null,
          }),
        })
          .then(function (r) { return r.json().then(function (b) { return { ok: r.ok, body: b }; }); })
          .then(function (res) {
            if (res.ok && res.body && res.body.booking_reference) {
              card.classList.add('done');
              if (statusEl) {
                statusEl.style.display = 'block';
                statusEl.textContent = 'Booked — reference ' + res.body.booking_reference;
              }
              messages.push({
                role: 'assistant',
                content: 'Your booking is confirmed. Reference: **' + res.body.booking_reference + '**. A confirmation will be sent to ' + (payload.customer_email || 'you') + '.',
              });
              renderMessages();
            } else {
              card.classList.add('error');
              var msg = (res.body && (res.body.message || res.body.error)) || 'Could not complete booking.';
              if (statusEl) { statusEl.style.display = 'block'; statusEl.textContent = msg; }
              // Part H: a venue that takes deposits books on its booking page — offer the page, not "Try again".
              if (res.body && res.body.booking_url && statusEl) {
                var link = document.createElement('a');
                link.href = res.body.booking_url;
                link.target = '_blank';
                link.rel = 'noopener';
                link.textContent = 'Open the booking page';
                link.style.cssText = 'display:block;margin-top:6px;color:inherit;text-decoration:underline;font-weight:600';
                statusEl.appendChild(link);
                if (goBtn) goBtn.style.display = 'none';
                if (cancelBtn) cancelBtn.disabled = false;
                return;
              }
              if (goBtn) { goBtn.disabled = false; goBtn.textContent = 'Try again'; }
              if (cancelBtn) cancelBtn.disabled = false;
              card.classList.remove('done');
            }
          })
          .catch(function () {
            card.classList.add('error');
            if (statusEl) { statusEl.style.display = 'block'; statusEl.textContent = 'Network error — please try again.'; }
            if (goBtn) { goBtn.disabled = false; goBtn.textContent = 'Try again'; }
            if (cancelBtn) cancelBtn.disabled = false;
          });
      };
    });

    if (isLoading || agentTyping) {
      container.innerHTML += '<div class="htchat-msg assistant"><div class="htchat-msg-bubble"><div class="htchat-typing">' +
        '<span style="background:' + getColor() + '"></span><span style="background:' + getColor() + '"></span><span style="background:' + getColor() + '"></span>' +
        '</div></div></div>';
    }

    container.scrollTop = container.scrollHeight;
  }

  function sendMessage(text) {
    var inputEl = document.getElementById('htchat-input');
    var msg = text || (inputEl && inputEl.value.trim());
    if (!msg || isLoading) return;
    if (widgetConfig && widgetConfig.gdpr_consent_required && !gdprAccepted) {
      renderMessages();
      return;
    }

    stopSpeaking();
    messages.push({ role: 'user', content: msg });
    if (inputEl) inputEl.value = '';
    document.getElementById('htchat-send-btn').disabled = true;
    isLoading = true;
    renderMessages();

    fetch(API + '/message', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ session_id: sessionId, message: msg, lang: lastUserLang, page_url: location.href }, marketingPayload())),
    })
      .then(function (r) { if (!r.ok) throw new Error('message failed'); return r.json(); })
      .then(function (data) {
        try { reportConfirmedLead(data); } catch (_) {}
        // Server may pause AI auto-reply when an agent has taken over the
        // conversation from the inbox. Show a friendly system note instead.
        if (data && data.ai_paused) {
          messages.push({ role: 'system', content: T.notified });
          isLoading = false;
          renderMessages();
          return;
        }
        var reply = data.response || data.message || 'Sorry, I could not process that.';
        // Structured-reply additions: quick-reply chips (follow_ups) and
        // tap-to-act buttons (actions). Both are optional — if the
        // backend / model didn't supply them we render the bubble exactly
        // like before.
        messages.push({
          role: 'assistant',
          content: reply,
          follow_ups: Array.isArray(data.follow_ups) ? data.follow_ups : [],
          actions:    Array.isArray(data.actions)    ? data.actions    : [],
        });
        // Mark this AI message as already-rendered so the poller skips it,
        // and advance the poll cursor past it.
        if (data.ai_message_id) {
          renderedAiIds[data.ai_message_id] = true;
          if (data.ai_message_id > lastMessageId) {
            lastMessageId = data.ai_message_id;
          }
        }
        isLoading = false;
        renderMessages();
        if (ttsEnabled) speak(reply);
      })
      .catch(function () {
        messages.push({ role: 'assistant', content: T.somethingWrong });
        isLoading = false;
        renderMessages();
      });
  }

  // ── Voice: Speech-to-Text ──
  //
  // Flow (primary — MediaRecorder → Whisper):
  //   1. Tap mic → request getUserMedia, start recording (webm/opus).
  //   2. Tap mic again → stop recording, upload blob to /transcribe.
  //   3. Server calls OpenAI Whisper with auto language detection and
  //      returns the transcript.
  //   4. Transcript lands in the input — user reviews/edits/sends manually.
  //      We NEVER auto-send. This fixes the "spoke Russian, got English
  //      garbage auto-sent" complaint and gives the visitor control.
  //
  // Fallback: If MediaRecorder is unavailable (rare), we use the Web Speech
  // API the same way — start/stop, result drops into input, manual send.
  var mediaRecorder = null;
  var mediaStream = null;
  var mediaChunks = [];
  var isTranscribing = false;

  function toggleListening() {
    if (isListening || isTranscribing) {
      stopListening();
    } else {
      startListening();
    }
  }

  function setMicRecordingUI(hintText) {
    var btn = document.getElementById('htchat-mic-btn');
    if (btn) { btn.className = 'recording'; btn.innerHTML = ICONS.micOff; }
    var hint = document.getElementById('htchat-input-hint');
    if (hint) hint.innerHTML = '<span class="recording-hint"><span class="recording-dot"></span>' + escapeHtml(hintText) + '</span>';
    var inputEl = document.getElementById('htchat-input');
    if (inputEl) { inputEl.placeholder = hintText; inputEl.style.borderColor = '#ef4444'; }
  }

  function setMicTranscribingUI() {
    var btn = document.getElementById('htchat-mic-btn');
    if (btn) { btn.className = 'recording'; btn.innerHTML = ICONS.mic; btn.disabled = true; }
    var hint = document.getElementById('htchat-input-hint');
    if (hint) hint.innerHTML = '<span class="recording-hint"><span class="recording-dot"></span>Transcribing…</span>';
    var inputEl = document.getElementById('htchat-input');
    if (inputEl) { inputEl.placeholder = 'Transcribing…'; inputEl.style.borderColor = '#f59e0b'; }
  }

  function startListening() {
    if (!hasSTT || isListening || isTranscribing) return;
    if (hasMediaRecorder) {
      startWhisperRecording();
    } else if (SpeechRecognition) {
      startBrowserStt();
    }
  }

  function stopListening() {
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      try { mediaRecorder.stop(); } catch (e) {}
      return;
    }
    if (recognition) {
      try { recognition.stop(); } catch (e) {}
    }
  }

  function cleanupMediaStream() {
    if (mediaStream) {
      try { mediaStream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
      mediaStream = null;
    }
    mediaRecorder = null;
    mediaChunks = [];
  }

  function pickRecorderMime() {
    // Order matters — pick the smallest file format the current browser can
    // produce. Whisper accepts all of these.
    var prefs = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/mpeg'];
    if (typeof MediaRecorder.isTypeSupported === 'function') {
      for (var i = 0; i < prefs.length; i++) {
        if (MediaRecorder.isTypeSupported(prefs[i])) return prefs[i];
      }
    }
    return '';
  }

  function startWhisperRecording() {
    navigator.mediaDevices.getUserMedia({ audio: true })
      .then(function (stream) {
        mediaStream = stream;
        mediaChunks = [];
        var mime = pickRecorderMime();
        try {
          mediaRecorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        } catch (e) {
          mediaRecorder = new MediaRecorder(stream);
        }

        mediaRecorder.addEventListener('dataavailable', function (e) {
          if (e.data && e.data.size > 0) mediaChunks.push(e.data);
        });
        mediaRecorder.addEventListener('stop', function () {
          isListening = false;
          var blob = new Blob(mediaChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
          cleanupMediaStream();
          if (blob.size < 800) {
            // Tap-and-release noise — nothing useful to transcribe.
            resetMicUI();
            return;
          }
          uploadForTranscription(blob);
        });
        mediaRecorder.addEventListener('error', function (e) {
          console.warn('HotelChat recorder error:', e);
          isListening = false;
          cleanupMediaStream();
          resetMicUI();
        });

        isListening = true;
        setMicRecordingUI('Listening… tap mic to stop');
        mediaRecorder.start();
      })
      .catch(function (err) {
        console.warn('HotelChat mic permission denied:', err);
        resetMicUI();
        // Fallback to native engine if the user denied but it might be cached
        if (SpeechRecognition) startBrowserStt();
      });
  }

  function uploadForTranscription(blob) {
    isTranscribing = true;
    setMicTranscribingUI();

    // Extension from mime for a sensible filename — Whisper sniffs by content
    // but a matching extension avoids format-rejection edge cases.
    var mime = blob.type || 'audio/webm';
    var ext = 'webm';
    if (mime.indexOf('mp4') !== -1) ext = 'mp4';
    else if (mime.indexOf('ogg') !== -1) ext = 'ogg';
    else if (mime.indexOf('mpeg') !== -1) ext = 'mp3';

    var fd = new FormData();
    fd.append('audio', blob, 'voice.' + ext);
    // Hint the detected/preferred language but let Whisper auto-detect when
    // "auto" or unset — best for multilingual sites.
    var cfgLang = (widgetConfig && widgetConfig.language) || (window.HotelChatConfig && window.HotelChatConfig.lang) || '';
    if (cfgLang && String(cfgLang).toLowerCase() !== 'auto') {
      fd.append('language', String(cfgLang).toLowerCase().slice(0, 2));
    }

    fetch(API + '/transcribe', { method: 'POST', body: fd })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        isTranscribing = false;
        var inputEl = document.getElementById('htchat-input');
        var sendBtn = document.getElementById('htchat-send-btn');
        var text = res && res.ok ? String(res.body.text || '').trim() : '';

        if (!text) {
          resetMicUI();
          if (inputEl) inputEl.placeholder = "Couldn't hear that — try again";
          return;
        }

        if (inputEl) {
          // Append if the user already typed something, otherwise replace.
          var existing = (inputEl.value || '').trim();
          inputEl.value = existing ? (existing + ' ' + text) : text;
          inputEl.focus();
          // Remember the detected language so the server replies in kind.
          if (res.body.language) {
            var detected = String(res.body.language).toLowerCase();
            lastUserLang = detected.length === 2 ? (LANG_DEFAULT_REGION_LOOKUP(detected) || detected) : detected;
          }
        }
        if (sendBtn) sendBtn.disabled = !(inputEl && inputEl.value.trim());
        resetMicUI();
      })
      .catch(function (err) {
        console.warn('HotelChat transcribe failed:', err);
        isTranscribing = false;
        resetMicUI();
        var inputEl = document.getElementById('htchat-input');
        if (inputEl) inputEl.placeholder = 'Transcription failed — try typing';
      });
  }

  // ── Browser SpeechRecognition fallback (same manual-send UX) ──
  // Web Speech API needs a BCP-47 locale ("en-US", "ru-RU") — a bare 2-letter
  // code is silently treated as English by most browsers, which is why widget
  // config lang="es" / "ru" previously transcribed as English.
  var LANG_DEFAULT_REGION = {
    en: 'en-US', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', it: 'it-IT',
    pt: 'pt-BR', ru: 'ru-RU', ja: 'ja-JP', ko: 'ko-KR', zh: 'zh-CN',
    ar: 'ar-SA', tr: 'tr-TR', nl: 'nl-NL', pl: 'pl-PL', sv: 'sv-SE',
    da: 'da-DK', no: 'nb-NO', fi: 'fi-FI', cs: 'cs-CZ', el: 'el-GR',
    he: 'he-IL', hi: 'hi-IN', hu: 'hu-HU', ro: 'ro-RO', uk: 'uk-UA',
    vi: 'vi-VN', th: 'th-TH', id: 'id-ID',
  };
  function LANG_DEFAULT_REGION_LOOKUP(two) { return LANG_DEFAULT_REGION[two]; }
  function toBcp47(raw) {
    if (!raw) return null;
    var s = String(raw).trim().replace('_', '-');
    if (!s) return null;
    if (s.indexOf('-') !== -1) {
      var parts = s.split('-');
      return parts[0].toLowerCase() + '-' + parts.slice(1).join('-').toUpperCase();
    }
    return LANG_DEFAULT_REGION[s.toLowerCase()] || null;
  }
  function resolveSttLang() {
    var navLang = navigator.language || navigator.userLanguage || '';
    var cfgLang = (widgetConfig && widgetConfig.language) || (window.HotelChatConfig && window.HotelChatConfig.lang) || '';
    var navBase = navLang.toLowerCase().slice(0, 2);
    var cfgBase = String(cfgLang).toLowerCase().slice(0, 2);
    if (navLang && navLang.indexOf('-') !== -1 && (!cfgBase || cfgBase === navBase)) return toBcp47(navLang);
    return toBcp47(cfgLang) || toBcp47(navLang) || 'en-US';
  }

  function startBrowserStt() {
    var sttLang = resolveSttLang();
    recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = sttLang;

    var finalTranscript = '';

    recognition.onstart = function () {
      isListening = true;
      setMicRecordingUI('Listening… tap mic to stop');
    };
    recognition.onresult = function (e) {
      var last = e.results[e.results.length - 1];
      if (!last || !last[0]) return;
      var combined = String(last[0].transcript || '').replace(/\s+/g, ' ').trim();
      finalTranscript = combined;
      var inputEl = document.getElementById('htchat-input');
      if (inputEl) {
        inputEl.value = combined;
        var sendBtn = document.getElementById('htchat-send-btn');
        if (sendBtn) sendBtn.disabled = !combined;
      }
    };
    recognition.onend = function () {
      isListening = false;
      recognition = null;
      resetMicUI();
      var text = finalTranscript.trim();
      if (text) {
        // No auto-send — the user reviews and taps Send.
        var inputEl = document.getElementById('htchat-input');
        if (inputEl) {
          inputEl.value = text;
          inputEl.focus();
        }
        lastUserLang = sttLang;
      }
    };
    recognition.onerror = function (e) {
      if (e.error !== 'aborted' && e.error !== 'no-speech') {
        console.warn('HotelChat STT error:', e.error);
      }
      isListening = false;
      recognition = null;
      resetMicUI();
    };
    try { recognition.start(); }
    catch (e) {
      console.warn('HotelChat STT start failed:', e);
      isListening = false;
      recognition = null;
      resetMicUI();
    }
  }

  function resetMicUI() {
    var c = widgetConfig || {};
    var btn = document.getElementById('htchat-mic-btn');
    if (btn) { btn.className = ''; btn.innerHTML = ICONS.mic; btn.disabled = false; }
    var hint = document.getElementById('htchat-input-hint');
    if (hint) hint.innerHTML = '<span>' + escapeHtml(c.input_hint_text || T.hint) + '</span>';
    var inputEl = document.getElementById('htchat-input');
    if (inputEl) { inputEl.placeholder = c.input_placeholder || T.placeholder; inputEl.style.borderColor = ''; }
  }

  // ── Voice: TTS ──
  function toggleTTS() {
    ttsEnabled = !ttsEnabled;
    if (!ttsEnabled) stopSpeaking();
    var btn = document.getElementById('htchat-tts-btn');
    if (btn) {
      btn.innerHTML = ttsEnabled ? ICONS.volume : ICONS.volumeOff;
      btn.className = ttsEnabled ? 'active' : '';
    }
  }

  // Pre-load voices — Chrome loads them asynchronously and getVoices()
  // returns [] until the voiceschanged event fires.
  var cachedVoices = [];
  if (hasTTS) {
    cachedVoices = speechSynthesis.getVoices();
    if (speechSynthesis.onvoiceschanged !== undefined) {
      speechSynthesis.onvoiceschanged = function () {
        cachedVoices = speechSynthesis.getVoices();
      };
    }
  }

  function speak(text) {
    if (!hasTTS || !ttsEnabled) return;
    try { speechSynthesis.cancel(); } catch (e) {}
    var cleaned = text.replace(/#{1,3}\s/g, '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/`(.+?)`/g, '$1').replace(/[-•*]\s+/g, '').replace(/\d+[.)]\s+/g, '').trim();
    if (!cleaned) return;
    var sentences = cleaned.match(/[^.!?\n]+[.!?\n]?/g) || [cleaned];
    var chunks = [];
    var cur = '';
    for (var i = 0; i < sentences.length; i++) {
      if ((cur + sentences[i]).length > 200) {
        if (cur) chunks.push(cur.trim());
        cur = sentences[i];
      } else { cur += sentences[i]; }
    }
    if (cur.trim()) chunks.push(cur.trim());

    isSpeaking = true;
    var idx = 0;
    // Chrome bug: speechSynthesis pauses after ~15s. Workaround: resume periodically.
    var resumeTimer = setInterval(function () {
      if (isSpeaking && speechSynthesis.paused) {
        try { speechSynthesis.resume(); } catch (e) {}
      }
    }, 5000);

    function next() {
      if (idx >= chunks.length || !ttsEnabled) {
        isSpeaking = false;
        clearInterval(resumeTimer);
        return;
      }
      var utt = new SpeechSynthesisUtterance(chunks[idx]);
      utt.rate = 1.05;
      utt.lang = lastUserLang;
      var voices = cachedVoices.length ? cachedVoices : speechSynthesis.getVoices();
      var langPrefix = (lastUserLang || 'en').split('-')[0].toLowerCase();
      var pref = voices.find(function (v) { return v.lang && v.lang.toLowerCase() === lastUserLang.toLowerCase(); })
        || voices.find(function (v) { return v.lang && v.lang.toLowerCase().indexOf(langPrefix) === 0; })
        || voices.find(function (v) { return v.name && v.name.indexOf('Google') > -1; });
      if (pref) utt.voice = pref;
      utt.onend = function () { idx++; next(); };
      utt.onerror = function () { idx++; next(); };
      try {
        speechSynthesis.speak(utt);
      } catch (e) {
        isSpeaking = false;
        clearInterval(resumeTimer);
      }
    }
    next();
  }

  function stopSpeaking() {
    if (hasTTS) { try { speechSynthesis.cancel(); } catch (e) {} }
    isSpeaking = false;
  }

  // ── Voice Agent: WebRTC ──
  function toggleVoiceCall() {
    if (isVoiceCall || isVoiceConnecting) {
      endVoiceCall();
    } else {
      startVoiceCall();
    }
  }

  function startVoiceCall() {
    if (isVoiceCall || isVoiceConnecting) return;
    isVoiceConnecting = true;
    var generation = ++voiceCallGeneration;
    showVoiceOverlay('Connecting…');

    // 1. Get ephemeral token from our backend
    return fetch(API + '/realtime-session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then(function (r) {
        if (!r.ok) {
          return r.text().then(function (raw) {
            var msg = 'HTTP ' + r.status;
            try {
              var d = JSON.parse(raw);
              msg = d.message || d.error || msg;
            } catch (e) { if (raw) msg = msg + ': ' + raw.substring(0, 200); }
            throw new Error(msg);
          });
        }
        return r.json();
      })
      .then(function (data) {
        if (generation !== voiceCallGeneration) return;
        if (!data.client_secret) throw new Error('No client secret');
        return connectWebRTC(data.client_secret, data.language_name || 'English', generation);
      })
      .catch(function (err) {
        if (generation !== voiceCallGeneration) return;
        console.error('HotelChat voice error:', err);
        endVoiceCall();
        alert('Voice call unavailable: ' + (err.message || 'Unknown error'));
      });
  }

  function connectWebRTC(ephemeralKey, languageName, generation) {
    // 2. Create PeerConnection
    var pc = new RTCPeerConnection();
    voicePc = pc;
    function requireCurrentAttempt() {
      if (generation !== voiceCallGeneration || voicePc !== pc) throw new Error('Voice call cancelled');
    }

    // 3. Set up audio output
    var audioEl = document.createElement('audio');
    voiceAudioEl = audioEl;
    audioEl.autoplay = true;
    pc.ontrack = function (e) {
      if (generation === voiceCallGeneration) audioEl.srcObject = e.streams[0];
    };

    // 4. Get microphone and add track
    return navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      // Permission may resolve after the visitor cancelled or began another
      // call. These tracks have no sender yet, so close them explicitly.
      try {
        requireCurrentAttempt();
        stream.getTracks().forEach(function (track) { pc.addTrack(track, stream); });
      } catch (err) {
        stream.getTracks().forEach(function (track) { track.stop(); });
        throw err;
      }

      // 5. Create data channel for events
      var channel = pc.createDataChannel('oai-events');
      voiceDataChannel = channel;
      channel.onopen = function () {
        if (generation !== voiceCallGeneration) return;
        isVoiceConnecting = false;
        isVoiceCall = true;
        updateVoiceCallUI(true);
        updateVoiceOverlayStatus('Listening…');
        // Greet the caller in the configured language. The instructions
        // field on response.create overrides session instructions for
        // this turn, so we re-pin the language here too — otherwise the
        // model picks one (frequently Spanish) for the greeting.
        var lang = languageName || 'English';
        channel.send(JSON.stringify({
          type: 'response.create',
          response: {
            output_modalities: ['audio'],
            instructions: 'Greet the caller warmly in ' + lang + ' and ask how you can help. You MUST speak ' + lang + ' for the entire conversation.',
          },
        }));
      };
      channel.onmessage = function (e) {
        if (generation !== voiceCallGeneration) return;
        handleRealtimeEvent(JSON.parse(e.data));
      };
      channel.onclose = function () {
        if (generation === voiceCallGeneration) endVoiceCall();
      };

      // 6. Create and set local offer
      return pc.createOffer();
    }).then(function (offer) {
      requireCurrentAttempt();
      return pc.setLocalDescription(offer);
    }).then(function () {
      requireCurrentAttempt();
      // 7. Use the session defaults supplied with the GA client secret.
      return fetch('https://api.openai.com/v1/realtime/calls', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + ephemeralKey,
          'Content-Type': 'application/sdp',
        },
        body: pc.localDescription.sdp,
      });
    }).then(function (r) {
      if (!r.ok) throw new Error('OpenAI Realtime SDP exchange failed');
      return r.text();
    }).then(function (sdp) {
      requireCurrentAttempt();
      return pc.setRemoteDescription({ type: 'answer', sdp: sdp });
    });
  }

  function handleRealtimeEvent(event) {
    if (!event || !event.type) return;

    switch (event.type) {
      case 'response.output_audio_transcript.done':
      case 'response.audio_transcript.done': // An already-open legacy session.
        // AI finished speaking — add transcript to chat
        if (event.transcript) {
          messages.push({ role: 'assistant', content: event.transcript });
          renderMessages();
        }
        break;

      case 'conversation.item.input_audio_transcription.completed':
        // User speech transcribed
        if (event.transcript) {
          messages.push({ role: 'user', content: event.transcript });
          renderMessages();
        }
        break;

      case 'input_audio_buffer.speech_started':
        updateVoiceOverlayStatus('Listening…');
        break;

      case 'input_audio_buffer.speech_stopped':
        updateVoiceOverlayStatus('Processing…');
        break;

      case 'response.audio.started':
      case 'response.created':
        updateVoiceOverlayStatus('Speaking…');
        break;

      case 'response.done':
        updateVoiceOverlayStatus('Listening…');
        break;

      case 'error':
        console.error('Realtime error:', event.error);
        break;
    }
  }

  function endVoiceCall() {
    // Invalidate asynchronous work before close() can fire channel callbacks.
    voiceCallGeneration++;
    isVoiceCall = false;
    isVoiceConnecting = false;
    var channel = voiceDataChannel;
    var pc = voicePc;
    var audioEl = voiceAudioEl;
    voiceDataChannel = null;
    voicePc = null;
    voiceAudioEl = null;

    if (channel) {
      try { channel.close(); } catch (e) {}
    }
    if (pc) {
      pc.getSenders().forEach(function (sender) {
        if (sender.track) sender.track.stop();
      });
      try { pc.close(); } catch (e) {}
    }
    if (audioEl) {
      audioEl.srcObject = null;
    }

    updateVoiceCallUI(false);
    removeVoiceOverlay();
  }

  function showVoiceOverlay(status) {
    removeVoiceOverlay();
    var panel = document.getElementById('htchat-panel');
    if (!panel) return;
    var overlay = document.createElement('div');
    overlay.id = 'htchat-voice-overlay';
    overlay.innerHTML = '\
      <div class="voice-wave" style="background:' + getColor() + '">' + ICONS.phone + '</div>\
      <p>Voice Call</p>\
      <span class="voice-status" id="htchat-voice-status">' + (status || 'Connecting…') + '</span>\
      <button class="end-call-btn" id="htchat-end-call">' + ICONS.phoneOff + ' End Call</button>';
    panel.appendChild(overlay);
    document.getElementById('htchat-end-call').onclick = endVoiceCall;
  }

  function updateVoiceOverlayStatus(text) {
    var el = document.getElementById('htchat-voice-status');
    if (el) el.textContent = text;
  }

  function removeVoiceOverlay() {
    var overlay = document.getElementById('htchat-voice-overlay');
    if (overlay) overlay.remove();
  }

  function updateVoiceCallUI(active) {
    var btn = document.getElementById('htchat-voice-call-btn');
    if (btn) {
      btn.className = active ? 'active' : '';
      btn.innerHTML = active ? ICONS.phoneOff : ICONS.phone;
      btn.title = active ? 'End voice call' : 'Voice call';
    }
  }

  // ── Helpers ──
  /**
   * Escape for interpolation into HTML *including quoted attributes*.
   *
   * The previous implementation assigned to textContent and read innerHTML
   * back. That escapes &, < and > — but NOT " or ' — because an element's
   * innerHTML never needs to quote them in text position. Roughly a dozen call
   * sites here interpolate the result into a quoted attribute (src="…",
   * alt="…", data-…="…") and two built an inline onclick JS string literal
   * delimited by single quotes. In those positions the old function escaped
   * nothing that mattered: a value containing a quote closed the attribute and
   * everything after it was parsed as markup.
   *
   * That is reachable. The card payloads are authored by the LLM (see the
   * [ROOM_CARD] parser below), so a prompt-injected page or a poisoned
   * knowledge base entry could put a quote into a field. The widget runs on the
   * venue's own domain, so the blast radius is their site, not ours.
   *
   * Escaping the five HTML-significant characters covers text, quoted-attribute
   * and unquoted-attribute positions alike. It does NOT make interpolation into
   * a JS string literal safe — nothing does — which is why the suggestion chips
   * below build DOM nodes instead.
   */
  function escapeHtml(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatText(text) {
    if (!text) return '';

    // Extract [ROOM_CARD]...[/ROOM_CARD] blocks before escaping HTML
    var rooms = [];
    var roomRegex = /\[ROOM_CARD\]([\s\S]*?)\[\/ROOM_CARD\]/g;
    var m;
    while ((m = roomRegex.exec(text)) !== null) {
      try { rooms.push(JSON.parse(m[1].trim())); } catch (e) {}
    }

    // Extract [SERVICE_CARD]...[/SERVICE_CARD] blocks
    var services = [];
    var serviceRegex = /\[SERVICE_CARD\]([\s\S]*?)\[\/SERVICE_CARD\]/g;
    while ((m = serviceRegex.exec(text)) !== null) {
      try { services.push(JSON.parse(m[1].trim())); } catch (e) {}
    }

    // Extract [BOOKING_CONFIRM]...[/BOOKING_CONFIRM] blocks
    var confirms = [];
    var confirmRegex = /\[BOOKING_CONFIRM\]([\s\S]*?)\[\/BOOKING_CONFIRM\]/g;
    while ((m = confirmRegex.exec(text)) !== null) {
      try { confirms.push(JSON.parse(m[1].trim())); } catch (e) {}
    }

    // Remove all block markers from text
    var cleanText = text
      .replace(roomRegex, '')
      .replace(serviceRegex, '')
      .replace(confirmRegex, '')
      .trim();

    // Format the remaining text
    var html = escapeHtml(cleanText)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`(.+?)`/g, '<code style="background:#f3f4f6;padding:1px 4px;border-radius:3px;font-size:12px">$1</code>')
      .replace(/\n/g, '<br>');

    if (rooms.length > 0) {
      html += '<div class="htchat-room-cards">';
      rooms.forEach(function (c) { html += renderRoomCard(c); });
      html += '</div>';
    }

    if (services.length > 0) {
      html += '<div class="htchat-room-cards">';
      services.forEach(function (c) { html += renderServiceCard(c); });
      html += '</div>';
    }

    if (confirms.length > 0) {
      confirms.forEach(function (c) { html += renderBookingConfirm(c); });
    }

    return html;
  }

  function renderServiceCard(card) {
    var imageUrl = card.image || '';
    if (imageUrl && imageUrl.indexOf('http') !== 0 && imageUrl.indexOf('data:') !== 0) {
      var base = API.replace(/\/api\/v1\/widget\/[^/]+$/, '');
      imageUrl = base + (imageUrl.indexOf('/') === 0 ? '' : '/') + imageUrl;
    }
    var imgHtml = imageUrl
      ? '<img class="htchat-service-card-img" src="' + escapeHtml(imageUrl) + '" alt="' + escapeHtml(card.name || '') + '" onerror="this.style.display=\'none\'" />'
      : '<div class="htchat-service-card-img"></div>';

    var priceLabel = '';
    if (card.price) {
      // Model-authored, rendered in text position — escape it.
      var curr = escapeHtml(card.currency || 'EUR');
      priceLabel = curr + ' ' + Number(card.price).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    }

    var metaBits = [];
    if (card.duration_minutes) metaBits.push(card.duration_minutes + ' min');
    var metaHtml = metaBits.length ? '<span class="htchat-service-card-meta">' + escapeHtml(metaBits.join(' • ')) + '</span>' : '';

    var safeName = escapeHtml(card.name || 'Service');

    return '<div class="htchat-service-card" data-service-name="' + safeName + '">' +
      imgHtml +
      '<div class="htchat-service-card-body">' +
        (card.category ? '<div class="htchat-service-card-cat">' + escapeHtml(card.category) + '</div>' : '') +
        '<div class="htchat-service-card-name">' + safeName + '</div>' +
        (card.description ? '<div class="htchat-service-card-desc">' + escapeHtml(card.description) + '</div>' : '') +
        '<div class="htchat-service-card-footer">' +
          metaHtml +
          (priceLabel ? '<div class="htchat-service-card-price">' + priceLabel + '</div>' : '') +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderBookingConfirm(data) {
    var color = getColor();
    var rows = '';
    var startLabel = data.start_at_label || data.start_at || '';
    var serviceName = escapeHtml(data.service_name || 'Service');

    if (data.master_name) rows += '<div class="htchat-confirm-card-row"><span>Specialist</span><strong>' + escapeHtml(data.master_name) + '</strong></div>';
    if (startLabel) rows += '<div class="htchat-confirm-card-row"><span>Start</span><strong>' + escapeHtml(startLabel) + '</strong></div>';
    if (data.duration_minutes) rows += '<div class="htchat-confirm-card-row"><span>Duration</span><strong>' + escapeHtml(data.duration_minutes + ' min') + '</strong></div>';
    if (data.customer_name) rows += '<div class="htchat-confirm-card-row"><span>Name</span><strong>' + escapeHtml(data.customer_name) + '</strong></div>';
    if (data.customer_email) rows += '<div class="htchat-confirm-card-row"><span>Email</span><strong>' + escapeHtml(data.customer_email) + '</strong></div>';
    if (data.customer_phone) rows += '<div class="htchat-confirm-card-row"><span>Phone</span><strong>' + escapeHtml(data.customer_phone) + '</strong></div>';

    var totalRow = '';
    if (data.price) {
      var curr = data.currency || 'EUR';
      totalRow = '<div class="htchat-confirm-card-total"><span>Total</span><span>' + curr + ' ' + Number(data.price).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + '</span></div>';
    }

    var payload = encodeURIComponent(JSON.stringify(data));

    return '<div class="htchat-confirm-card" data-confirm-payload="' + payload + '">' +
      '<div class="htchat-confirm-card-title">Confirm booking</div>' +
      '<div class="htchat-confirm-card-service">' + serviceName + '</div>' +
      rows +
      totalRow +
      '<div class="htchat-confirm-card-actions">' +
        '<button class="htchat-confirm-card-btn htchat-confirm-card-btn-secondary" data-confirm-cancel>Cancel</button>' +
        '<button class="htchat-confirm-card-btn htchat-confirm-card-btn-primary" data-confirm-go style="background:' + color + '">Confirm</button>' +
      '</div>' +
      '<div class="htchat-confirm-card-status" data-confirm-status style="display:none"></div>' +
    '</div>';
  }

  function renderRoomCard(card) {
    var color = getColor();
    var bookUrl = buildBookingUrl(card);
    var imgHtml = '';
    var imageUrl = card.image || '';

    // Absolutize relative image URLs
    if (imageUrl && imageUrl.indexOf('http') !== 0 && imageUrl.indexOf('data:') !== 0) {
      var base = API.replace(/\/api\/v1\/widget\/[^/]+$/, '');
      imageUrl = base + (imageUrl.indexOf('/') === 0 ? '' : '/') + imageUrl;
    }

    if (imageUrl) {
      imgHtml = '<img class="htchat-room-card-img" src="' + escapeHtml(imageUrl) + '" alt="' + escapeHtml(card.name || '') + '" onerror="this.style.display=\'none\'" />';
    }

    var amenitiesHtml = '';
    if (card.amenities && card.amenities.length) {
      amenitiesHtml = '<div class="htchat-room-card-amenities">';
      card.amenities.slice(0, 5).forEach(function (a) {
        amenitiesHtml += '<span class="htchat-room-card-amenity">' + escapeHtml(a) + '</span>';
      });
      amenitiesHtml += '</div>';
    }

    var priceLabel = '';
    if (card.price) {
      // Model-authored, rendered in text position — escape it.
      var curr = escapeHtml(card.currency || 'EUR');
      priceLabel = curr + ' ' + Number(card.price).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
      if (card.per_night !== false) priceLabel += ' <small>/night</small>';
      else priceLabel += ' <small>total</small>';
    }

    var infoHtml = '';
    if (card.max_guests) {
      // Coerced, not escaped: this is meant to be a count, and the card JSON is
      // authored by the model, so a non-numeric value is malformed input rather
      // than something to render. Number() turns any injection attempt into NaN,
      // which the guard below drops.
      var guests = Number(card.max_guests);
      infoHtml = isFinite(guests) && guests > 0
        ? '<div class="htchat-room-card-info">Up to ' + guests + ' guests</div>'
        : '';
    }

    var safeUrl = bookUrl ? escapeHtml(bookUrl) : '';

    return '<div class="htchat-room-card"' + (safeUrl ? ' data-book-url="' + safeUrl + '"' : '') + '>' +
      imgHtml +
      '<div class="htchat-room-card-body">' +
        '<div class="htchat-room-card-name">' + escapeHtml(card.name || 'Room') + '</div>' +
        (card.description ? '<div class="htchat-room-card-desc">' + escapeHtml(card.description) + '</div>' : '') +
        amenitiesHtml +
        '<div class="htchat-room-card-footer">' +
          '<div>' +
            (priceLabel ? '<div class="htchat-room-card-price">' + priceLabel + '</div>' : '') +
            infoHtml +
          '</div>' +
          (safeUrl ? '<button class="htchat-room-card-book" style="background:' + color + '">Book Now</button>' : '') +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function buildBookingUrl(card) {
    // Build a URL to the booking widget with pre-filled params
    var wc = widgetConfig || {};
    var baseUrl = wc.booking_widget_url || '';
    if (!baseUrl) {
      // Fallback: use the loyalty platform's booking widget page with org context
      var origin = API.replace(/\/api\/v1\/widget\/[^/]+$/, '');
      if (origin) baseUrl = origin + '/booking-widget?org=' + encodeURIComponent(wc.organization_id || '');
    }
    if (!baseUrl) return '';

    var params = [];
    if (card.id) params.push('room=' + encodeURIComponent(card.id));
    if (card.check_in) params.push('check_in=' + encodeURIComponent(card.check_in));
    if (card.check_out) params.push('check_out=' + encodeURIComponent(card.check_out));
    if (card.max_guests) params.push('adults=' + encodeURIComponent(card.max_guests > 2 ? 2 : card.max_guests));

    var sep = baseUrl.indexOf('?') >= 0 ? '&' : '?';
    return baseUrl + (params.length ? sep + params.join('&') : '');
  }

  // ── Popup Rules Engine ──
  var popupRules = [];
  // Persisted "rule already fired this session" set. Key = rule.id, value =
  // ms timestamp. Stored in sessionStorage so navigating to another page on
  // the same site doesn't re-fire the same proactive popup. Cleared
  // automatically when the browser session ends (tab close), so the next
  // visit gets a fresh chance.
  var POPUP_FIRED_KEY    = 'htchat:popup_fired_rules';
  var POPUP_SHOWN_KEY    = 'htchat:popup_shown_session';
  function loadFiredRules() {
    try {
      var raw = sessionStorage.getItem(POPUP_FIRED_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
  }
  function saveFiredRules(m) {
    try { sessionStorage.setItem(POPUP_FIRED_KEY, JSON.stringify(m)); } catch (e) {}
  }
  var firedRules = loadFiredRules();
  // Global "any popup fired this session" — what the user actually asked for:
  // popup auto-opens ONCE per browsing session, not once per page. Reading from
  // sessionStorage means refresh + cross-page navigation both inherit the flag.
  var popupShown = false;
  try { popupShown = sessionStorage.getItem(POPUP_SHOWN_KEY) === '1'; } catch (e) {}
  var pageOpenedAt = Date.now();
  var maxScrollPct = 0;
  var exitIntentBound = false;
  // Snapshot visitor-type at page load, BEFORE initSession() saves a session
  // key to localStorage. Otherwise the first popup opens the panel, creates a
  // session, and the second popup sees hasSession=true → "returning".
  var isReturningVisitor = false;
  try { isReturningVisitor = !!localStorage.getItem(STORAGE_KEY); } catch (e) {}

  function loadPopupRules() {
    // Short-circuit: a popup has already fired this session (refresh,
    // navigation, or the user closed the panel). No need to hit the API
    // or wire up scroll / exit-intent / time-delay listeners.
    if (popupShown) return;
    fetch(API + '/popup-rules').then(function (r) { return r.json(); }).then(function (data) {
      popupRules = (data && data.rules) || [];
      if (popupRules.length > 0) {
        startPopupEngine();
      }
    }).catch(function () {});
  }

  function startPopupEngine() {
    // Evaluate page_load / on_load rules immediately
    evaluateRules('page_load', 0);
    evaluateRules('on_load', 0);

    // Time-based rules: check every second
    // Admin saves as 'time_delay', widget historically used 'time_on_page' — check both
    setInterval(function () {
      var elapsed = Math.floor((Date.now() - pageOpenedAt) / 1000);
      evaluateRules('time_delay', elapsed);
      evaluateRules('time_on_page', elapsed);
    }, 1000);

    // Scroll-based rules
    // Admin saves as 'scroll_depth', widget historically used 'scroll_percent' — check both
    window.addEventListener('scroll', function () {
      var scrollTop = window.pageYOffset || document.documentElement.scrollTop;
      var docHeight = Math.max(document.documentElement.scrollHeight - window.innerHeight, 1);
      maxScrollPct = Math.max(maxScrollPct, Math.round((scrollTop / docHeight) * 100));
      evaluateRules('scroll_depth', maxScrollPct);
      evaluateRules('scroll_percent', maxScrollPct);
    }, { passive: true });

    // Exit intent (mouse leaves viewport from top)
    if (!exitIntentBound) {
      exitIntentBound = true;
      document.addEventListener('mouseout', function (e) {
        if (e.clientY <= 0) {
          evaluateRules('exit_intent', 0);
        }
      });
    }
  }

  function evaluateRules(triggerType, currentValue) {
    // ONE popup per SESSION, not per page load. Once any rule has fired
    // — even on a previous page — don't auto-open again until the user
    // closes the browser. Visitors clicking through 5 site sections
    // shouldn't get pestered 5 times.
    if (popupShown) return;
    for (var i = 0; i < popupRules.length; i++) {
      var rule = popupRules[i];
      if (firedRules[rule.id]) continue;
      if (rule.trigger_type !== triggerType) continue;

      // Check trigger value threshold (admin saves time_delay / scroll_depth;
      // widget historically used time_on_page / scroll_percent — handle both)
      if ((triggerType === 'time_on_page' || triggerType === 'time_delay') && currentValue < (parseInt(rule.trigger_value) || 5)) continue;
      if ((triggerType === 'scroll_percent' || triggerType === 'scroll_depth') && currentValue < (parseInt(rule.trigger_value) || 50)) continue;

      // URL matching
      if (rule.url_match_value && !matchUrl(rule.url_match_type, rule.url_match_value)) continue;

      // Visitor type — use the snapshot taken at page load, not live
      // localStorage (which changes once initSession fires).
      if (rule.visitor_type && rule.visitor_type !== 'any') {
        if (rule.visitor_type === 'new' && isReturningVisitor) continue;
        if (rule.visitor_type === 'returning' && !isReturningVisitor) continue;
      }

      // Fire this rule — and persist both flags so a refresh / navigation
      // within the same browser session doesn't replay the popup.
      firedRules[rule.id] = Date.now();
      saveFiredRules(firedRules);
      popupShown = true;
      try { sessionStorage.setItem(POPUP_SHOWN_KEY, '1'); } catch (e) {}
      showPopupMessage(rule);
      trackImpression(rule.id);
      break; // only one popup at a time
    }
  }

  function matchUrl(type, value) {
    var url = location.href;
    if (!value) return true;
    if (type === 'exact') return url === value;
    if (type === 'contains') return url.indexOf(value) >= 0;
    if (type === 'regex') {
      try { return new RegExp(value).test(url); } catch (e) { return false; }
    }
    return true;
  }

  function showPopupMessage(rule) {
    if (!rule.message) return;
    // Auto-open the chat panel and inject the popup message as a system greeting
    if (!isOpen) {
      togglePanel();
    }
    // Add as a proactive assistant message
    messages.push({ role: 'assistant', content: rule.message });
    renderMessages();

    // Add quick replies if present
    if (Array.isArray(rule.quick_replies) && rule.quick_replies.length > 0) {
      var container = document.getElementById('htchat-messages');
      if (container) {
        var qrHtml = '<div class="htchat-suggestions" style="padding:4px 0">';
        rule.quick_replies.forEach(function (qr) {
          if (qr && String(qr).trim()) {
            // Same delegated dispatch as the welcome chips — see the comment
            // there. Popup quick replies are admin-authored, so the apostrophe
            // breakage hit venues writing ordinary English.
            qrHtml += '<button type="button" class="htchat-suggestion" data-htchat-suggestion="' +
              escapeHtml(String(qr)) + '">' + escapeHtml(String(qr)) + '</button>';
          }
        });
        qrHtml += '</div>';
        container.innerHTML += qrHtml;
        container.scrollTop = container.scrollHeight;
      }
    }
  }

  function trackImpression(ruleId) {
    fetch(API + '/popup-impression', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rule_id: ruleId }),
    }).catch(function () {});
  }

  // ── Boot ──
  // Defer init to an idle frame so we never block the host page's
  // critical rendering path. requestIdleCallback runs after the
  // browser finishes high-priority work (layout, paint); the 2s
  // timeout fallback guarantees the launcher still appears on
  // pages that stay perpetually busy. setTimeout(0) is the
  // graceful fallback for Safari + older browsers that don't ship
  // requestIdleCallback yet.
  function boot() {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(init, { timeout: 2000 });
    } else {
      setTimeout(init, 0);
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();

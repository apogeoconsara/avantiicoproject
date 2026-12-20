/* Atlas — icon set.
   Brand marks are simplified, flat re-drawings for a prototype (not official assets).
   UI icons are 24px stroke icons in the Lucide style. */
(function (A) {
  'use strict';
  const s = (body) => `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;
  const u = (body) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;

  A.brand = {
    teams: s('<circle cx="23.5" cy="8" r="3.4" fill="#7B83EB"/><path d="M19 12.5h9.6a1 1 0 0 1 1 1V21a4.6 4.6 0 0 1-4.6 4.6h-.4A5 5 0 0 1 19.6 21v-7a1.5 1.5 0 0 1-.6-1.5Z" fill="#5059C9"/><circle cx="14.5" cy="7" r="4.6" fill="#7B83EB"/><rect x="7.5" y="12" width="14.5" height="17" rx="5.5" fill="#7B83EB"/><rect x="1.5" y="9" width="15" height="15" rx="2.2" fill="#4B53BC"/><path d="M5.6 14.2h6.8M9 14.2v7.4" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>'),
    outlook: s('<rect x="9" y="4" width="21" height="24" rx="2.5" fill="#1B7FD3"/><path d="M9.5 10.5 19.5 18l10-7.5" fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="1.6" stroke-linejoin="round"/><rect x="9" y="21.5" width="21" height="6.5" rx="2.2" fill="#0A5AA8"/><rect x="1.5" y="8" width="17" height="17" rx="2.5" fill="#0F6CBD"/><ellipse cx="10" cy="16.5" rx="4.1" ry="4.9" fill="none" stroke="#fff" stroke-width="2.2"/>'),
    sharepoint: s('<circle cx="17.5" cy="10" r="8.5" fill="#036C70"/><circle cx="23" cy="17.5" r="7.5" fill="#1A9BA1"/><circle cx="17.5" cy="24" r="6.3" fill="#37C6D0"/><rect x="1.5" y="8" width="16" height="16" rx="2.2" fill="#03787C"/><path d="M12.4 13.3c-3.3-1.6-5.4 0-5.4 1.5 0 3 5.4 1.6 5.4 4.3 0 1.9-2.6 2.5-5.3 1" stroke="#fff" stroke-width="1.8" fill="none" stroke-linecap="round"/>'),
    asana: s('<circle cx="16" cy="9" r="5.7" fill="#F06A6A"/><circle cx="8" cy="21.8" r="5.7" fill="#F06A6A"/><circle cx="24" cy="21.8" r="5.7" fill="#F06A6A"/>'),
    m365: s('<path d="M3.5 9.5 17 3c1.3-.6 2.7.3 2.7 1.7v5.2L10.6 14v11l-7.1-3.6z" fill="#D83B01"/><path d="M19.7 4.7c0-1 1-1.7 1.9-1.3l5.7 2.7c.8.4 1.3 1.1 1.3 2v15.2c0 .8-.4 1.5-1.1 1.9L21 28.6c-.8.4-1.3 0-1.3-.9z" fill="#FF8A3C"/><path d="M10.6 14l9.1-4.1v17.6l-9.1-4.1z" fill="#F25C19"/><path d="M3.5 21.4l7.1 3.6 9.1 4.5-9-1.7-7.2-3.2z" fill="#A82C00" opacity=".55"/>'),
    d365: s('<path d="M4 3.8 19 9.4c1.3.5 2.2 1.7 2.2 3.1v3.2L9 11.2V8.1L4 6.2z" fill="#0B53CE"/><path d="M9 11.2 21.2 15.7 9 20.8z" fill="#8661C5"/><path d="M4 28.2 19 22.6c1.3-.5 2.2-1.7 2.2-3.1v-3.8L9 20.8v3.1L4 25.8z" fill="#2B88D8"/><path d="M4 3.8v22l5-2z" fill="#002050" opacity=".9"/>'),
    flow: s('<path fill="#1245B8" d="M1 4h17l13 12-13 12H1l12-12z"/><path fill="#257AEA" d="M1 4h17l13 12H13Z"/><path fill="#69C3FF" d="M18 4h-4L2 16h11l5 5 7-7z"/>'),
    dataverse: s('<ellipse cx="16" cy="8" rx="11" ry="4.5" fill="#2ED3C3"/><path d="M5 8v16c0 2.5 4.9 4.5 11 4.5s11-2 11-4.5V8c0 2.5-4.9 4.5-11 4.5S5 10.5 5 8Z" fill="#00897B"/><path d="M5 16c0 2.5 4.9 4.5 11 4.5S27 18.5 27 16" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1.4"/>'),
    atlas: s('<rect x="1" y="1" width="30" height="30" rx="9" fill="url(#atlasGrad)"/><path d="M16 7.5 24 24.5M16 7.5 8 24.5M11 19.5h10" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/><circle cx="16" cy="7" r="2.6" fill="#fff"/>'),
    policy: s('<rect x="1" y="1" width="30" height="30" rx="8" fill="#0E8A78"/><path d="M16 6.5 24 9.6v6.2c0 4.6-3.2 7.9-8 9.7-4.8-1.8-8-5.1-8-9.7V9.6z" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="m12.4 15.8 2.6 2.6 4.8-5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'),
    human: s('<rect x="1" y="1" width="30" height="30" rx="8" fill="#D9820B"/><circle cx="14" cy="12" r="4.2" fill="none" stroke="#fff" stroke-width="2"/><path d="M6.5 25c.6-4.2 3.8-6.4 7.5-6.4 1.6 0 3 .4 4.2 1.1" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/><path d="m18.5 23.2 2.4 2.4 4.8-5.2" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'),
    clock: s('<rect x="1" y="1" width="30" height="30" rx="8" fill="#0F6CBD"/><circle cx="16" cy="16" r="8" fill="none" stroke="#fff" stroke-width="2"/><path d="M16 11v5.4l3.6 2" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>')
  };

  A.ui = {
    play: u('<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>'),
    pause: u('<rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor"/><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor"/>'),
    next: u('<path d="M5 4.5v15l10-7.5z" fill="currentColor"/><path d="M19 5v14"/>'),
    restart: u('<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>'),
    search: u('<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>'),
    chevR: u('<path d="m9 18 6-6-6-6"/>'),
    chevD: u('<path d="m6 9 6 6 6-6"/>'),
    chevL: u('<path d="m15 18-6-6 6-6"/>'),
    check: u('<path d="M20 6 9 17l-5-5"/>'),
    x: u('<path d="M18 6 6 18M6 6l12 12"/>'),
    warn: u('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>'),
    info: u('<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>'),
    lock: u('<rect x="4" y="10.5" width="16" height="10.5" rx="2"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/>'),
    clock: u('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>'),
    user: u('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
    shield: u('<path d="M20 13c0 5-3.5 7.5-7.7 9a1 1 0 0 1-.7 0C7.5 20.500 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.500-1.200 6.200-2.700a1.200 1.200 0 0 1 1.500 0C14.500 3.800 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>'),
    db: u('<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>'),
    sparkle: u('<path d="M12 3l1.9 5.6L19.500 10.500l-5.600 1.900L12 18l-1.900-5.600L4.500 10.500l5.600-1.900z"/><path d="M19 3v4M21 5h-4"/>'),
    bolt: u('<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>'),
    cog: u('<circle cx="12" cy="12" r="3"/><path d="M19.400 15a1.700 1.700 0 0 0 .3 1.800l.1.1a2 2 0 1 1-2.800 2.800l-.1-.1a1.700 1.700 0 0 0-1.800-.3 1.700 1.700 0 0 0-1 1.500V21a2 2 0 1 1-4 0v-.1a1.700 1.700 0 0 0-1.100-1.500 1.700 1.700 0 0 0-1.800.3l-.1.1a2 2 0 1 1-2.800-2.800l.1-.1a1.700 1.700 0 0 0 .3-1.800 1.700 1.700 0 0 0-1.500-1H3a2 2 0 1 1 0-4h.1a1.700 1.700 0 0 0 1.500-1.100 1.700 1.700 0 0 0-.3-1.800l-.1-.1a2 2 0 1 1 2.800-2.800l.1.100a1.700 1.700 0 0 0 1.800.3H9a1.700 1.700 0 0 0 1-1.500V3a2 2 0 1 1 4 0v.1a1.700 1.700 0 0 0 1 1.500 1.700 1.700 0 0 0 1.800-.3l.1-.1a2 2 0 1 1 2.800 2.800l-.1.100a1.700 1.700 0 0 0-.3 1.800V9a1.700 1.700 0 0 0 1.500 1H21a2 2 0 1 1 0 4h-.1a1.700 1.700 0 0 0-1.500 1z"/>'),
    book: u('<path d="M12 5v16"/><path d="M20 19a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2h-4a5 5 0 0 0-4 2 5 5 0 0 0-4-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4a5 5 0 0 1 4 2 5 5 0 0 1 4-2z"/>'),
    file: u('<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8l6 6v12a2 2 0 0 1-2 2z"/><path d="M14 2v6h6M9 13h6M9 17h6"/>'),
    list: u('<path d="M13 5h8M13 12h8M13 19h8"/><path d="m3 17 2 2 4-4M3 7l2 2 4-4"/>'),
    link: u('<path d="M15 3h6v6M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>'),
    cal: u('<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'),
    mail: u('<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>'),
    msg: u('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
    loader: u('<path d="M21 12a9 9 0 1 1-6.2-8.560"/>'),
    plus: u('<path d="M5 12h14M12 5v14"/>'),
    minus: u('<path d="M5 12h14"/>'),
    fit: u('<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>'),
    bug: u('<path d="M8 2l1.9 1.9M16 2l-1.900 1.900M9 7.100V6a3 3 0 0 1 6 0v1.100"/><path d="M12 20c-3.300 0-6-2.700-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.300-2.700 6-6 6zM12 20v-9M6.500 13H2M17.500 13H22"/>'),
    trash: u('<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>'),
    eye: u('<path d="M2 12s3.500-7 10-7 10 7 10 7-3.500 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
    key: u('<circle cx="8" cy="15" r="4"/><path d="m10.800 12.200 9.200-9.200M17 6l3 3"/>'),
    sidebarL: u('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>'),
    sidebarR: u('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>'),
    target: u('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>'),
    route: u('<circle cx="6" cy="19" r="3"/><path d="M9 19h8.500a3.500 3.500 0 0 0 0-7h-11a3.500 3.500 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>'),
    brain: u('<path d="M12 5a3 3 0 1 0-5.900.800A4 4 0 0 0 4 12.500a4 4 0 0 0 2 3.500 3 3 0 0 0 6 1V5z"/><path d="M12 5a3 3 0 1 1 5.900.800A4 4 0 0 1 20 12.500a4 4 0 0 1-2 3.500 3 3 0 0 1-6 1"/>'),
    package: u('<path d="m7.500 4.270 9 5.150M21 8a2 2 0 0 0-1-1.730l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.730l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="m3.300 7 8.700 5 8.700-5M12 22V12"/>')
  };

  A.ico = (n, cls) => `<span class="ico ${cls || ''}">${A.ui[n] || ''}</span>`;
  A.brandIco = (n, cls) => `<span class="bico ${cls || ''}">${A.brand[n] || ''}</span>`;
})(window.Atlas = window.Atlas || {});

(() => {
  const hosts = [...document.querySelectorAll('[id^="__pan_qr_transfer_host__"]')];
  return JSON.stringify({
    hosts: hosts.length,
    wraps: hosts.map((h) => (h.shadowRoot ? h.shadowRoot.querySelectorAll('.wrap').length : -1)),
    fabTexts: hosts.map((h) => {
      const sr = h.shadowRoot;
      return sr ? [...sr.querySelectorAll('.fab')].map((b) => b.textContent.trim()).join('|') : '';
    }),
    overlay: !!document.querySelector('[id^="__pan_qr_transfer_host__"]')?.shadowRoot?.querySelector('.ov'),
  });
})()

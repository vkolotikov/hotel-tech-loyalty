(() => {
    const query = new URLSearchParams(location.search);
    history.replaceState(null, '', location.pathname);
    try {
        const state = query.get('state');
        const code = query.get('code');
        if (state && state === sessionStorage.getItem('crm:marketing:state')) {
            sessionStorage.removeItem('crm:marketing:state');
            sessionStorage.setItem('crm:marketing:response', JSON.stringify({ state, code, at: Date.now() }));
        }
    } finally {
        location.replace('/crm/integrations?tab=marketing');
    }
})();

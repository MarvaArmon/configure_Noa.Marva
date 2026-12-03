/* Live sharing through Firebase: one config for the whole site (the pages and the Layout Studio).
   The key is not kept in the repo. The Pages workflow puts the FIREBASE_API_KEY secret in place of the placeholder,
   and on this computer studio/sync-key.local.js (ignored by git) sets it. Without a key everything stays local. */
window.IVPOLE_SYNC = {
  email: 'studio@ivpole.app',   // the one shared sign-in account; the page asks only for its password
  sdk: 'https://www.gstatic.com/firebasejs/10.14.1/',
  firebase: {
    apiKey: '__FIREBASE_API_KEY__', authDomain: 'iv-workspace-c86ae.firebaseapp.com',
    databaseURL: 'https://iv-workspace-c86ae-default-rtdb.europe-west1.firebasedatabase.app',
    projectId: 'iv-workspace-c86ae', appId: '1:6913359693:web:9d081492b7ca87f4330104'
  }
};
(function () {
  var s = document.currentScript;
  if (s && /^(localhost|127\.0\.0\.1)$/.test(location.hostname))
    document.write('<script src="' + new URL('../studio/sync-key.local.js', s.src).href + '"><\/script>');
})();

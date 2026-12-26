import 'core-js/stable';
import 'regenerator-runtime/runtime';
import 'whatwg-fetch';
import 'url-search-params-polyfill';

if (typeof window !== 'undefined' && typeof window.__pbInstallFetchProxy === 'function') {
  window.__pbInstallFetchProxy();
}

// The address of a service the hub calls or opens in a browser, typed by an admin.
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

function serviceAddress(value, { required = false } = {}) {
  const raw = String(value ?? '').trim();
  if (!raw) {
    if (required) throw fail('Enter the slicer address');
    return '';
  }
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`);
  } catch {
    url = null;
  }
  if (!url?.hostname || raw.length > 300 || !['http:', 'https:'].includes(url.protocol))
    throw fail('The address should look like http://192.168.1.20:6868');
  if (url.username || url.password) throw fail('Enter the access token in its own field, not in the address');
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
}

// Why a service didn't answer, in words that say what to check.
function unreachable(err) {
  const code = err?.cause?.code || err?.code;
  if (code === 'ECONNREFUSED') return 'The slicer refused the connection. Check the address and port';
  if (['ENOTFOUND', 'EAI_AGAIN'].includes(code)) return 'The slicer address was not found';
  if (err?.name === 'TimeoutError' || ['ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT'].includes(code))
    return 'The slicer did not answer';
  if (/CERT|SSL|TLS|SELF_SIGNED/i.test(String(code))) return "The slicer's certificate was not accepted";
  return 'Could not connect to the slicer';
}

module.exports = { fail, serviceAddress, unreachable };

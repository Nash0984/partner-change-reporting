// A software WebAuthn authenticator for tests: an ES256 key pair that registers with "none" attestation and signs
// assertions. The caller chooses whether each ceremony reports user verification (the UV flag), so a test can show
// that the server refuses a passkey that did not verify the person.
import crypto from 'node:crypto';

const b64url = bytes => Buffer.from(bytes).toString('base64url');
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest();

const FLAG_UP = 0x01;
const FLAG_UV = 0x04;
const FLAG_AT = 0x40;

function cborHead(major, value) {
  if (value < 24) return Buffer.from([(major << 5) | value]);
  if (value < 256) return Buffer.from([(major << 5) | 24, value]);
  const head = Buffer.alloc(3);
  head[0] = (major << 5) | 25;
  head.writeUInt16BE(value, 1);
  return head;
}

// Enough CBOR for an attestation object: integers, byte strings, text strings and maps (a Map keeps integer keys).
function cbor(value) {
  if (Buffer.isBuffer(value))
    return Buffer.concat([cborHead(2, value.length), value]);
  if (typeof value === 'string') {
    const text = Buffer.from(value, 'utf8');
    return Buffer.concat([cborHead(3, text.length), text]);
  }
  if (typeof value === 'number')
    return value >= 0 ? cborHead(0, value) : cborHead(1, -1 - value);
  const entries = value instanceof Map ? [...value] : Object.entries(value);
  return Buffer.concat([
    cborHead(5, entries.length),
    ...entries.flatMap(([key, entry]) => [cbor(key), cbor(entry)]),
  ]);
}

export function createVirtualPasskey({rpId, origin}) {
  const {publicKey, privateKey} = crypto.generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  });
  const jwk = publicKey.export({format: 'jwk'});
  const credentialId = crypto.randomBytes(32);
  let signCount = 0;
  const rpIdHash = sha256(Buffer.from(rpId));

  const clientData = (type, challenge) =>
    Buffer.from(
      JSON.stringify({type, challenge, origin, crossOrigin: false}),
      'utf8',
    );

  return {
    id: b64url(credentialId),
    // `options` is the body of /passkey/generate-register-options.
    register(options, {userVerified = true} = {}) {
      const coseKey = new Map([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, Buffer.from(jwk.x, 'base64url')],
        [-3, Buffer.from(jwk.y, 'base64url')],
      ]);
      const counter = Buffer.alloc(4);
      const idLength = Buffer.alloc(2);
      idLength.writeUInt16BE(credentialId.length);
      const authData = Buffer.concat([
        rpIdHash,
        Buffer.from([FLAG_UP | FLAG_AT | (userVerified ? FLAG_UV : 0)]),
        counter,
        Buffer.alloc(16),
        idLength,
        credentialId,
        cbor(coseKey),
      ]);
      const attestationObject = cbor({fmt: 'none', attStmt: {}, authData});
      return {
        id: b64url(credentialId),
        rawId: b64url(credentialId),
        type: 'public-key',
        clientExtensionResults: {},
        response: {
          attestationObject: b64url(attestationObject),
          clientDataJSON: b64url(
            clientData('webauthn.create', options.challenge),
          ),
          transports: ['internal'],
        },
      };
    },
    // `options` is the body of /passkey/generate-authenticate-options.
    authenticate(options, {userVerified = true} = {}) {
      signCount += 1;
      const counter = Buffer.alloc(4);
      counter.writeUInt32BE(signCount);
      const authData = Buffer.concat([
        rpIdHash,
        Buffer.from([FLAG_UP | (userVerified ? FLAG_UV : 0)]),
        counter,
      ]);
      const clientDataJSON = clientData('webauthn.get', options.challenge);
      const signature = crypto.sign(
        'sha256',
        Buffer.concat([authData, sha256(clientDataJSON)]),
        {key: privateKey, dsaEncoding: 'der'},
      );
      return {
        id: b64url(credentialId),
        rawId: b64url(credentialId),
        type: 'public-key',
        clientExtensionResults: {},
        response: {
          authenticatorData: b64url(authData),
          clientDataJSON: b64url(clientDataJSON),
          signature: b64url(signature),
        },
      };
    },
  };
}

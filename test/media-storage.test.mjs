import test from 'node:test';
import assert from 'node:assert/strict';
import OSS from 'ali-oss';
import { ossReferenceLinks } from '../media-storage.mjs';

const config = { region: 'cn-hangzhou', bucket: 'example-test-bucket', prefix: 'test/references',
  accessKeyId: 'test-id', accessKeySecret: 'test-secret', customDomain: 'https://oss.example.test' };
const file = { id: 'reference', name: 'reference.png', size: 20, path: '/test/reference.png' };
const metadata = size => ({ res: { headers: { 'content-length': String(size) } } });
const ossError = (code, status, fields) => Object.assign(new Error('Do not expose the original request URL: https://example.test/?secret=test'), { code, status, ...fields });

test('parallel reference quotes upload a missing object once and subsequent quotes only reuse it', async t => {
  let uploaded = false;
  const head = t.mock.method(OSS.prototype, 'head', async () => {
    if (!uploaded) throw ossError('NoSuchKey', 404);
    return metadata(file.size);
  });
  const put = t.mock.method(OSS.prototype, 'put', async (name, path, options) => {
    assert.equal(name, 'test/references/reference.png');
    assert.equal(path, file.path);
    assert.equal(options.headers['x-oss-forbid-overwrite'], 'true');
    uploaded = true;
  });
  const sign = t.mock.method(OSS.prototype, 'signatureUrlV4', async () => 'https://oss.example.test/reference.png');
  const quote = () => ossReferenceLinks(config, [file], { reuse: true });
  const results = await Promise.all([quote(), quote()]);
  assert.deepEqual(await quote(), results[0]);
  assert.deepEqual(results[0], results[1]);
  assert.equal(put.mock.callCount(), 1);
  assert.equal(head.mock.callCount(), 2);
  assert.equal(sign.mock.callCount(), 3);
});

test('uses the configured OSS CNAME when the default public endpoint is forbidden', async t => {
  t.mock.method(OSS.prototype, 'head', async function () {
    if (!this.options.cname) throw ossError('PublicEndpointForbidden', 400);
    throw ossError('NoSuchKey', 404);
  });
  const put = t.mock.method(OSS.prototype, 'put', async function () { assert.equal(this.options.cname, true); });
  t.mock.method(OSS.prototype, 'signatureUrlV4', async function () {
    assert.equal(this.options.cname, true);
    return 'https://oss.example.test/reference.png';
  });
  assert.equal((await ossReferenceLinks(config, [file], { reuse: true }))[0].type, 'image');
  assert.equal(put.mock.callCount(), 1);
  await assert.rejects(ossReferenceLinks({ ...config, customDomain: '' }, [file], { reuse: true }), /禁止通过默认公网 Endpoint.*PublicEndpointForbidden/);
});

test('OSS size mismatches and storage errors are actionable and omit request URLs', async t => {
  let failure;
  t.mock.method(OSS.prototype, 'head', async () => {
    if (failure) throw failure;
    return metadata(file.size + 1);
  });
  const reuse = () => ossReferenceLinks(config, [file], { reuse: true });
  await assert.rejects(reuse(), /同名素材大小与原文件不同/);
  failure = ossError('NoSuchBucket', 404, { requestId: 'test-request-id' });
  await assert.rejects(reuse(), error => error.status === 422 && /找不到 OSS Bucket.*NoSuchBucket.*test-request-id/.test(error.message) && !error.message.includes('secret='));
  failure = ossError('Unprocessable', 422);
  await assert.rejects(reuse(), error => error.status === 422 && !error.message.includes('secret='));
});

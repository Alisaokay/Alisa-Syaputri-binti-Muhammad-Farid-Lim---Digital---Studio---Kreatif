const assert = require('node:assert/strict');
const { createAppServer } = require('./server');

async function runTests() {
  const server = await createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    console.log('1. Testing /api/bootstrap and seeded media assets...');
    const bootRes = await fetch(`${baseUrl}/api/bootstrap`);
    assert.equal(bootRes.status, 200);
    const boot = await bootRes.json();
    assert.equal(boot.items.filter((i) => i.type === 'image').length >= 6, true);
    assert.equal(boot.items.filter((i) => i.type === 'audio').length >= 4, true);
    assert.equal(boot.items.filter((i) => i.type === 'pdf').length >= 3, true);

    const imgItem = boot.items.find((i) => i.type === 'image');
    const audioItem = boot.items.find((i) => i.type === 'audio');
    const pdfItem = boot.items.find((i) => i.type === 'pdf');

    const imgResp = await fetch(`${baseUrl}${imgItem.file_url}`);
    assert.equal(imgResp.status, 200);
    assert.ok((imgResp.headers.get('content-type') || '').includes('image/svg+xml'));

    const audioRangeResp = await fetch(`${baseUrl}${audioItem.file_url}`, {
      headers: { Range: 'bytes=0-1023' },
    });
    assert.equal(audioRangeResp.status, 206);
    assert.ok((audioRangeResp.headers.get('content-range') || '').startsWith('bytes 0-1023/'));

    const pdfResp = await fetch(`${baseUrl}${pdfItem.file_url}`);
    assert.equal(pdfResp.status, 200);
    const pdfText = await pdfResp.text();
    assert.ok(pdfText.startsWith('%PDF-1.4'));

    console.log('2. Testing user registration, like, subscribe, comment & RBAC...');
    const uniqueSuffix = Date.now();
    const regResp = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: `testuser_${uniqueSuffix}`,
        displayName: 'Penguji Platform',
        email: `test_${uniqueSuffix}@example.com`,
        password: 'password123',
      }),
    });
    assert.equal(regResp.status, 201);
    const userCookie = (regResp.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(userCookie.startsWith('ak_session='));

    const likeResp = await fetch(`${baseUrl}/api/items/${imgItem.id}/like`, {
      method: 'POST',
      headers: { Cookie: userCookie },
    });
    assert.equal(likeResp.status, 200);
    const likeData = await likeResp.json();
    assert.equal(likeData.liked, true);

    const subResp = await fetch(`${baseUrl}/api/subscriptions/toggle`, {
      method: 'POST',
      headers: { Cookie: userCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ tier: 'VIP' }),
    });
    assert.equal(subResp.status, 200);
    const subData = await subResp.json();
    assert.equal(subData.subscribed, true);

    const commentResp = await fetch(`${baseUrl}/api/items/${pdfItem.id}/comments`, {
      method: 'POST',
      headers: { Cookie: userCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'Buku PDF ini sangat berguna dan rekaannya menarik!' }),
    });
    assert.equal(commentResp.status, 201);
    const commentData = await commentResp.json();
    assert.equal(commentData.comment.content, 'Buku PDF ini sangat berguna dan rekaannya menarik!');

    const forbiddenAdmin = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Cookie: userCookie },
    });
    assert.equal(forbiddenAdmin.status, 403);

    console.log('3. Testing Admin login, multipart upload, edit, and delete...');
    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'admin', password: 'admin123' }),
    });
    assert.equal(adminLogin.status, 200);
    const adminCookie = (adminLogin.headers.get('set-cookie') || '').split(';')[0];

    const overviewResp = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(overviewResp.status, 200);
    const overview = await overviewResp.json();
    assert.ok(overview.users.some((u) => u.username === `testuser_${uniqueSuffix}`));

    const form = new FormData();
    form.append('type', 'image');
    form.append('title', 'Ujian Karya Muat Naik');
    form.append('category', 'Ujian');
    form.append('description', 'Karya ujian multipart');
    form.append('featured', '1');
    const svgBlob = new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"></svg>'], {
      type: 'image/svg+xml',
    });
    form.append('file', svgBlob, 'ujian.svg');

    const uploadResp = await fetch(`${baseUrl}/api/admin/items`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
      body: form,
    });
    assert.equal(uploadResp.status, 201);
    const uploaded = await uploadResp.json();
    assert.equal(uploaded.item.title, 'Ujian Karya Muat Naik');

    const patchResp = await fetch(`${baseUrl}/api/admin/items/${uploaded.item.id}`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Ujian Karya Dikemaskini' }),
    });
    assert.equal(patchResp.status, 200);
    const patched = await patchResp.json();
    assert.equal(patched.item.title, 'Ujian Karya Dikemaskini');

    const delResp = await fetch(`${baseUrl}/api/admin/items/${uploaded.item.id}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    });
    assert.equal(delResp.status, 200);

    // Clean up test user so database stays clean for user preview
    const createdUser = overview.users.find((u) => u.username === `testuser_${uniqueSuffix}`);
    if (createdUser) {
      await fetch(`${baseUrl}/api/admin/users/${createdUser.id}`, {
        method: 'DELETE',
        headers: { Cookie: adminCookie },
      });
    }

    console.log('ALL E2E TESTS PASSED!');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});

import assert from 'assert';

// Minimal browser API stubs, installed before the library is loaded

class FakeWebSocket {
    static instances = [];
    constructor(url) {
        this.url = url;
        this.readyState = 0;
        this.sent = [];
        FakeWebSocket.instances.push(this);
    }
    send(data) { this.sent.push(JSON.parse(data)); }
    close() { this.readyState = 3; if (this.onclose) this.onclose(); }
    open() { this.readyState = 1; this.onopen(); }
    receive(obj) { this.onmessage({ data: JSON.stringify(obj) }); }
}

class FakePeerConnection {
    constructor(conf) {
        this.conf = conf;
        this.iceGatheringState = 'new';
        this.signalingState = 'stable';
        this.localDescription = null;
        this.closed = false;
    }
    addTrack() {}
    createOffer() { return Promise.resolve({ type: 'offer', sdp: 'local-offer' }); }
    createAnswer() { return Promise.resolve({ type: 'answer', sdp: 'local-answer' }); }
    setLocalDescription(d) {
        this.localDescription = d;
        if (d.type === 'offer') this.signalingState = 'have-local-offer';
        return Promise.resolve();
    }
    setRemoteDescription(d) {
        this.signalingState = d.type === 'offer' ? 'have-remote-offer' : 'stable';
        return Promise.resolve();
    }
    close() { this.closed = true; }
}

globalThis.WebSocket = FakeWebSocket;
globalThis.RTCPeerConnection = FakePeerConnection;
globalThis.RTCSessionDescription = class { constructor(d) { Object.assign(this, d); } };

const { Verto } = await import('vertojs');

const tick = () => new Promise(r => setTimeout(r, 0));
const wait = ms => new Promise(r => setTimeout(r, ms));

function makeVerto() {
    FakeWebSocket.instances = [];
    const verto = new Verto({
        transportConfig: { socketUrl: 'wss://example', login: 'u', passwd: 'p' },
        ice_timeout: 20,
    });
    return verto;
}

describe('Verto', function() {
    it('sends queued requests in order once the socket opens', function() {
        const verto = makeVerto();
        verto.login();
        const call = verto.call([], '100');
        call.dtmf('1');
        const ws = FakeWebSocket.instances[0];
        ws.open();
        assert.deepEqual(ws.sent.map(m => m.method), ['login', 'verto.info']);
    });

    it('rejects login with the error object of the reply', async function() {
        const verto = makeVerto();
        const p = verto.login();
        const ws = FakeWebSocket.instances[0];
        ws.open();
        ws.receive({ jsonrpc: '2.0', id: ws.sent[0].id, error: { code: -32001, message: 'Authentication Failure' } });
        await assert.rejects(p, { code: -32001, message: 'Authentication Failure' });
    });

    it('ignores replies that are null or for unknown calls', function() {
        const verto = makeVerto();
        verto.login();
        const ws = FakeWebSocket.instances[0];
        ws.open();
        ws.onmessage({ data: 'null' });
        ws.receive({ jsonrpc: '2.0', method: 'verto.bye', params: { callID: 'unknown' } });
        ws.receive({ jsonrpc: '2.0', method: 'verto.answer', params: { callID: 'unknown' } });
    });

    it('keeps dispatching after a handler is unsubscribed by id', function() {
        const verto = makeVerto();
        let calls = 0;
        const id = verto.subscribeEvent('x', () => {});
        verto.subscribeEvent('x', () => calls++);
        verto.unsubscribeEvent('x', id);
        verto.unsubscribeEvent('missing', 'nope');
        verto.dispatchEvent('x');
        assert.equal(calls, 1);
    });

    it('answers an incoming call after the ICE timeout and cleans it up on bye', async function() {
        const verto = makeVerto();
        verto.login();
        const ws = FakeWebSocket.instances[0];
        ws.open();

        let call;
        verto.subscribeEvent('invite', c => { call = c; });
        ws.receive({ jsonrpc: '2.0', id: 99, method: 'verto.invite', params: { callID: 'c1', sdp: 'remote-offer' } });
        assert.ok(call);

        let byes = 0;
        call.subscribeEvent('bye', () => byes++);
        call.answer([]);
        await wait(60);

        const answer = ws.sent.find(m => m.method === 'verto.answer');
        assert.ok(answer, 'verto.answer should be sent even if ICE gathering never completes');
        assert.equal(answer.params.sdp, 'local-answer');
        assert.equal(ws.sent.filter(m => m.method === 'verto.invite').length, 0);

        ws.receive({ jsonrpc: '2.0', id: 100, method: 'verto.bye', params: { callID: 'c1' } });
        ws.receive({ jsonrpc: '2.0', id: 101, method: 'verto.bye', params: { callID: 'c1' } });
        call.hangup();
        assert.equal(byes, 1);
        assert.equal(ws.sent.filter(m => m.method === 'verto.bye').length, 0);
    });

    it('does not reconnect after logout and can log in again', async function() {
        const verto = makeVerto();
        verto.login();
        FakeWebSocket.instances[0].open();
        verto.logout();
        await wait(1100);
        assert.equal(FakeWebSocket.instances.length, 1);
        verto.login();
        await tick();
        assert.equal(FakeWebSocket.instances.length, 2);
    }).timeout(3000);
});

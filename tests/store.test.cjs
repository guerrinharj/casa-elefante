/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test")
const assert = require("node:assert/strict")
const { readFileSync } = require("node:fs")
const { createHash } = require("node:crypto")
const ts = require("typescript")
const { NextResponse } = require("next/server")

// Fail closed. Only explicitly supplied in-memory dependencies are available.
function load(file, mocks = {}, globals = {}) {
    const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    })
    const result = {}
    const imports = {
        "server-only": {},
        "next/server": { NextResponse },
        "@/lib/logger": { logger: { error() {}, info() {}, warn() {} } },
        ...mocks,
    }
    new Function("exports", "require", ...Object.keys(globals), outputText)(
        result, name => {
            assert.ok(Object.hasOwn(imports, name), name)
            return imports[name]
        }, ...Object.values(globals),
    )
    return result
}

test("paginação e filtros combinados, sem preço de atacado nem contagem na segunda página", async () => {
    const { catalogQuery } = load("lib/catalog.ts")
    const { createClient } = require("@supabase/supabase-js")
    const db = createClient("https://fixture.invalid", "fixture", {
        global: { fetch: async (url, init) => {
            const q = new URL(url).searchParams
            assert.equal(q.get("genre"), "in.(Jazz,Rock)")
            assert.equal(q.get("year"), "in.(1999,2000)")
            assert.equal(q.get("order"), "created_at.desc,id.desc")
            assert.equal(q.get("offset"), "24")
            assert.equal(q.get("limit"), "24")
            assert.equal(q.get("wholesale_only"), "eq.false")
            assert.ok(!q.get("select").includes("wholesale_price"))
            assert.ok(!new Headers(init.headers).get("prefer")?.includes("count=exact"))
            return Response.json([])
        } },
    })
    const result = await catalogQuery(db, { genre: "Jazz,Rock", year: "1999,2000" }, false, 1, false)
    assert.equal(result.error, null)
})

test("polling limitado, aba oculta, retorno, erro, estado terminal e desmontagem", async () => {
    const document = new EventTarget()
    let now = 0, calls = 0, timer, expired = 0
    const { startPaymentPoll } = load("lib/payment-poll.ts", {}, {
        document, Date: { now: () => now },
        setTimeout(fn, delay) { timer = { fn, delay } },
        clearTimeout() { timer = null },
    })
    async function tick() {
        const { fn, delay } = timer
        timer = null
        now += delay
        await fn()
    }
    const stop = startPaymentPoll(async () => {
        if (++calls === 1) throw Error("offline")
        return calls === 2
    }, () => expired++)
    await tick()
    assert.equal(timer.delay, 6000)
    document.hidden = true
    document.dispatchEvent(new Event("visibilitychange"))
    assert.equal(timer, null)
    document.hidden = false
    document.dispatchEvent(new Event("visibilitychange"))
    await tick()
    assert.equal(timer, null)
    stop()
    calls = 0
    startPaymentPoll(async () => { calls++; return false }, () => expired++)
    while (timer && calls < 100) await tick()
    assert.equal(expired, 1)
    assert.equal(calls, 33)
    startPaymentPoll(async () => false, () => expired++)()
    assert.equal(timer, null)
})

test("alteração administrativa e expiração seletiva após RPC simulada", async () => {
    const tags = [], changes = []
    const cache = { revalidatePath() {}, revalidateTag(tag, opts) { tags.push([tag,opts.expire]) } }
    const store = load("lib/public-store.ts", { "next/cache": cache, "@supabase/supabase-js": {} })
    const mocks = {
        "next/cache": cache, "@/lib/public-store": store,
        "@/lib/auth": { requireProductManager() {}, getStoreStaff: () => ({ profile: null }) },
        "@/lib/supabase/server": {},
        "@/lib/supabase/admin": { createAdminClient: () => ({
            rpc(name, input) { changes.push([name,input.p_product_id]); return { error: null } },
        }) },
    }
    const { invalidateStore } = load("app/admin/cache-actions.ts", mocks)
    await invalidateStore("catalog")
    assert.deepEqual(tags, [])
    const { saveRecordOfTheWeek } = load("app/admin/produtos/record-of-the-week-actions.ts", mocks)
    const data = new FormData()
    data.set("operation","save")
    data.set("productId","1")
    data.set("comment","Teste")
    await saveRecordOfTheWeek("",data)
    assert.deepEqual(changes,[["set_record_of_the_week","1"]])
    assert.deepEqual(tags,[["catalog",0]])
})

test("webhook Pix e cartão simulados recusam assinatura ou valor inválidos e finalizam uma única vez", async () => {
    const id = "00000000-0000-4000-8000-000000000001"
    const order = { id, payment_id: "ORDE_1", total: 50 }
    let pending = true, emails = 0, invalidations = 0
    const db = { from(table) {
        let update = false
        return {
            select() { return this }, eq() { return this }, or() { return this },
            update() { update = true; return this },
            maybeSingle() {
                assert.equal(table,"orders")
                if (!update) return { data: order }
                const data = pending ? order : null
                pending = false
                return { data }
            },
            then(resolve) { assert.equal(table,"order_items"); resolve({ data: [] }) },
        }
    } }
    const charge = { status: "PAID", amount: { value: 4999, currency: "BRL" }, payment_method: { type: "PIX" } }
    const snapshot = { id: order.payment_id, reference_id: id, charges: [charge] }
    const mocks = {
        "node:crypto": require("node:crypto"),
        "@/lib/supabase/admin": { createAdminClient: () => db },
        "@/lib/pagbank": { getPagBankConfig: () => ({ token: "fixture" }), getPagBankOrder: () => snapshot },
        "@/lib/public-store": { expireCatalog() { invalidations++ } },
        "@/lib/emails/order-notifications": { scheduleOrderEmails() { emails++ } },
        "@/lib/shipping/melhor-envio-shipment": { isAutomaticShipmentEnabled: () => false },
    }
    mocks["@/lib/pagbank-checkout"] = load("lib/pagbank-checkout.ts", mocks)
    const { POST } = load("app/api/pagbank/webhook/route.ts",mocks)
    const body = JSON.stringify({ id: order.payment_id })
    const signature = createHash("sha256").update("fixture-"+body).digest("hex")
    const notify = (value = signature) => POST(new Request("https://fixture.invalid", {
        method: "POST", body, headers: { "x-authenticity-token": value },
    }))
    assert.equal((await notify("invalid")).status,401)
    for (const type of ["PIX","CREDIT_CARD"]) {
        pending = true
        emails = invalidations = 0
        charge.payment_method.type = type
        charge.amount.value = 4999
        assert.equal((await notify()).status,503)
        assert.ok(pending)
        charge.amount.value = 5000
        assert.equal((await notify()).status,200)
        assert.equal((await notify()).status,200)
        assert.equal(emails,1)
        assert.equal(invalidations,1)
    }
})

test("importação de apresentações preserva a ordem do CSV e mistura MP3 e links", async () => {
    const { indexAudioFiles, prepareTracks } = load("lib/performance-import.ts")
    const { uploadTracks } = load("lib/performance-audio.ts")
    const files = indexAudioFiles([new File([], "a.mp3"), new File([], "B.mp3")])
    const link = "https://example.invalid/interludio.mp3"
    const row = { audio_file: "b.mp3 | | a.mp3", audio_url: "|" + link + "|", audio_title: "Início|Interlúdio|Fim" }
    const { tracks, errors } = prepareTracks(row, files)
    assert.deepEqual(errors, [])
    const uploaded = []
    const bucket = {
        upload: async (path, file) => { uploaded.push(file.name); return {} },
        getPublicUrl: path => ({ data: { publicUrl: path } }),
    }
    const paths = []
    const result = await uploadTracks({ storage: { from: () => bucket } }, tracks, paths)
    assert.deepEqual(uploaded, ["B.mp3", "a.mp3"])
    assert.deepEqual(result, [
        { title: "Início", url: paths[0] },
        { title: "Interlúdio", url: link },
        { title: "Fim", url: paths[1] },
    ])
})

test("CSV antigo, apresentação sem áudio e erros de associação das faixas", () => {
    const { indexAudioFiles, prepareTracks } = load("lib/performance-import.ts")
    const files = indexAudioFiles(["a.mp3", "b.mp3", "B.mp3"].map(name => new File([], name)))
    const prepare = (audio_file, audio_url = "", audio_title = "") =>
        prepareTracks({ audio_file, audio_url, audio_title }, files)
    assert.deepEqual(prepare(""), { tracks: [], errors: [] })
    assert.equal(prepare("a.mp3").tracks[0].title, "a")
    assert.deepEqual(prepare("x.mp3", "https://example.invalid/x.mp3").errors, [])
    assert.match(prepare("a.mp3|x.mp3").errors[0], /Faixa 2.*x.mp3/)
    assert.match(prepare("b.mp3").errors[0], /mais de um/)
    assert.match(prepare("a.mp3|").errors[0], /Faixa 2/)
    assert.match(prepare("", "https://example.invalid/a|invalid").errors[0], /Faixa 2/)
    assert.match(prepare("a.mp3", "", "Um|Dois").errors[0], /títulos/)
})

test("capas do Toda Terça Tem preservam o original e não repetem a ampliação", async () => {
    const base = "https://fixture.invalid/storage/v1/object/public/musicas/"
    const uploads = []
    const bucket = {
        async upload(path, file, options) {
            uploads.push({ path, file, options })
            return { error: null }
        },
        getPublicUrl(path) { return { data: { publicUrl: base + path } } },
    }
    let requests = 0
    const { saveCover, upscaleCover } = load("lib/performance-cover.ts", {
        "@/lib/supabase/client": { createClient: () => ({ storage: { from: () => bucket } }) },
    }, {
        fetch: async () => { requests++; throw new Error("CORS") },
    })
    const paths = []
    for (const version of ["ai-2x-v1", "ai-4x-v1"]) {
        const processed = base + "covers/" + version + "/abc.webp"
        assert.equal(await saveCover(processed, paths), processed)
    }
    assert.equal(requests, 0)
    const external = "https://fixture.invalid/photo.jpg"
    assert.equal(await saveCover(external, paths), external)
    assert.equal(requests, 1)
    const gif = new File(["GIF89a"], "original.gif", { type: "image/gif" })
    assert.equal(await upscaleCover(gif), null)
    assert.equal(await saveCover(gif, paths), base + paths[0])
    assert.equal(uploads.length, 1)
    assert.equal(uploads[0].file, gif)
    assert.equal(uploads[0].options.upsert, false)
    assert.deepEqual(paths, [uploads[0].path])
})

test("webhook consulta a chave EC por tipo e verifica o corpo original", async () => {
    const crypto = require("node:crypto")
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" })
    const urls = []
    const api = load("lib/pagbank.ts", {}, {
        process: { env: { PAGBANK_ENV: "sandbox", PAGBANK_TOKEN: "fixture" } },
        fetch: async url => {
            urls.push(url)
            return Response.json(url.endsWith("/webhook")
                ? { public_key: publicKey.export({ type: "spki", format: "der" }).toString("base64") }
                : { id: "ORDE_1" })
        },
    })
    const { POST } = load("app/api/pagbank/webhook/route.ts", {
        "node:crypto": crypto, "@/lib/pagbank": api,
        "@/lib/pagbank-checkout": {}, "@/lib/supabase/admin": {},
    })
    const body = JSON.stringify({ id: "ORDE_1" })
    const signature = crypto.sign("sha256", Buffer.from(body), privateKey).toString("base64")
    const send = payload => POST(new Request("https://fixture.invalid", {
        method: "POST", body: payload, headers: { "x-payload-signature": signature },
    }))
    assert.equal((await send(body + " ")).status, 401)
    assert.equal((await send(body)).status, 200)
    const base = "https://sandbox.api.pagseguro.com"
    assert.deepEqual(urls, [base+"/public-keys/webhook", base+"/public-keys/webhook", base+"/orders/ORDE_1"])
})

test("estorno 40008 consulta o saldo sem repetir o POST", async () => {
    const orderId = crypto.randomUUID(), requestId = crypto.randomUUID()
    for (const [refunded, status, outcome] of [[0,503,"failed"],[1000,200,"completed"],[null,409,"pending"],[500,409,"pending"]]) {
        const charge = { id: "CHAR_1", status: "PAID", amount: {
            currency: "BRL", value: 1000, summary: { paid: 1000, refunded: 0 },
        } }
        let result = "pending"
        const calls = []
        const api = load("lib/pagbank.ts", {}, {
            process: { env: { PAGBANK_ENV: "sandbox", PAGBANK_TOKEN: "fixture" } },
            fetch: async (url, options) => {
                calls.push(options.method+" "+new URL(url).pathname)
                if (url.endsWith("/orders/ORDE_1")) return Response.json({
                    id: "ORDE_1", reference_id: orderId, charges: [charge],
                })
                if (options.method === "POST") return Response.json({
                    error_messages: [{ code: refunded === 0 ? 40008 : "40008" }],
                }, { status: 400 })
                if (refunded === null) throw Error("offline")
                charge.amount.summary.refunded = refunded
                return Response.json(charge)
            },
        })
        const db = {
            from(table) {
                return {
                    select() { return this }, eq() { return this }, insert() { return {} },
                    update(values) { if (values.status) result = values.status; return this },
                    maybeSingle() { return { data: table === "orders" ? {
                        status: "paid", total: 10, payment_provider: "pagbank", payment_id: "ORDE_1",
                    } : null } },
                }
            },
            rpc() { result = "completed"; return {} },
        }
        const { POST } = load("app/api/refunds/route.ts", {
            "@/lib/auth": { requireAdmin: () => ({ user: { id: "admin" } }) },
            "@/lib/pagbank": api, "@/lib/refunds": load("lib/refunds.ts"),
            "@/lib/supabase/admin": { createAdminClient: () => db },
            "@/lib/emails/order-notifications": { scheduleOrderEmails() {} },
        })
        const response = await POST(new Request("https://fixture.invalid", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ orderId, requestId, amount: 1000, type: "total", reason: "other" }),
        }))
        assert.equal(response.status, status)
        assert.equal(result, outcome)
        assert.deepEqual(calls, ["GET /orders/ORDE_1","POST /charges/CHAR_1/cancel","GET /charges/CHAR_1"])
    }
})

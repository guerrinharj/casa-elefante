import "server-only";

import { FocusNfeError, focusNfeRequest, focusNfeUrl, getFocusNfeEnvironment } from "@/lib/nfe/focus";
import { createAdminClient } from "@/lib/supabase/admin";

type Fields = Record<string, unknown>;
type FiscalConfig = {
    emitente: Fields;
    destinatarios?: Record<string, { inscricao_estadual: string }>;
    operacoes: Record<string, {
        nota: Fields;
        produtos: Record<string, Fields>;
    }>;
};
type FocusInvoice = {
    ref?: string;
    status: string;
    cnpj_emitente?: string;
    chave_nfe?: string;
    caminho_danfe?: string;
    caminho_xml_nota_fiscal?: string;
};

export class InvoiceError extends Error {
    constructor(message: string, readonly status = 409) { super(message); }
}

export function invoiceAutomationConfigured() {
    return Boolean(process.env.FOCUS_NFE_TOKEN?.trim() && process.env.FOCUS_NFE_FISCAL_CONFIG?.trim());
}

function config(): FiscalConfig {
    try {
        const raw = process.env.FOCUS_NFE_FISCAL_CONFIG?.trim();
        if (!raw) throw new Error();
        const parsed = JSON.parse(raw);
        const value = typeof parsed === "string" ? JSON.parse(parsed) : parsed;
        if (!/^\d{14}$/.test(value?.emitente?.cnpj_emitente ?? "") ||
            !/^[A-Z]{2}$/.test(value?.emitente?.uf_emitente ?? "") ||
            !value.operacoes || typeof value.operacoes !== "object") throw new Error();
        return value;
    } catch {
        throw new InvoiceError("Configure FOCUS_NFE_FISCAL_CONFIG com o emitente e as regras fiscais aprovadas.", 503);
    }
}

function documentUrl(path?: string) {
    if (!path) return null;
    const url = focusNfeUrl(path);
    const hosts = [focusNfeUrl("/").hostname, "focusnfe.s3.sa-east-1.amazonaws.com"];
    return url.protocol === "https:" && hosts.includes(url.hostname) && !url.username && !url.password ? url.href : null;
}

async function lookup(reference: string) {
    try {
        return await focusNfeRequest<FocusInvoice>(`/v2/nfe/${reference}`);
    } catch (error) {
        if (error instanceof FocusNfeError && error.status === 404) return null;
        throw error;
    }
}

function referenceFor(orderId: string) {
    return `casa${orderId.replaceAll("-", "").toLowerCase()}`;
}

function cents(value: unknown) {
    if (value == null || (typeof value !== "number" && typeof value !== "string") || value === "") {
        throw new InvoiceError("Há valores ausentes no pedido.");
    }
    const result = Math.round(Number(value) * 100);
    if (!Number.isSafeInteger(result) || result < 0) throw new InvoiceError("Há valores inválidos no pedido.");
    return result;
}

async function invoicePayload(db: ReturnType<typeof createAdminClient>, orderId: string, fiscal: FiscalConfig) {
    const [orderResult, requestResult, itemsResult] = await Promise.all([
        db.from("orders").select("status,customer_name,customer_email,shipping_address,shipping,subtotal,discount_amount,total").eq("id", orderId).maybeSingle(),
        db.from("order_shipping_requests").select("customer_document,customer_phone").eq("order_id", orderId).maybeSingle(),
        db.from("order_items").select("product_id,product_name,quantity,unit_price").eq("order_id", orderId).order("product_id"),
    ]);
    const order = orderResult.data;
    const request = requestResult.data;
    const items = itemsResult.data;
    if (orderResult.error || requestResult.error || itemsResult.error) throw new InvoiceError("Não foi possível consultar os dados fiscais do pedido.", 503);
    if (order?.status !== "paid" || !request || !items?.length) throw new InvoiceError("O pedido precisa estar pago e ter os dados de entrega e os itens registrados.");

    const document = request.customer_document;
    const address = order.shipping_address;
    const textFields = [order.customer_name, address?.street, address?.number, address?.neighborhood, address?.city];
    if (!/^(\d{11}|\d{14})$/.test(document) || !/^[A-Z]{2}$/.test(address?.state ?? "") ||
        !/^\d{8}$/.test(String(address?.postalCode ?? "").replace(/\D/g, "")) ||
        textFields.some(value => typeof value !== "string" || !value.trim())) {
        throw new InvoiceError("Confira o documento e o endereço do destinatário.");
    }

    const documentType = document.length === 14 ? "cnpj" : "cpf";
    const ruleKey = `${address.state}:${documentType}`;
    const operation = fiscal.operacoes[ruleKey];
    if (!operation || typeof operation.nota?.natureza_operacao !== "string" ||
        ![1, 2, 9].includes(operation.nota.indicador_inscricao_estadual_destinatario as number) ||
        ![0, 1, 2, 3, 4, 9].includes(operation.nota.modalidade_frete as number)) {
        throw new InvoiceError(`Cadastre as regras fiscais para ${ruleKey} em FOCUS_NFE_FISCAL_CONFIG.`);
    }

    const registration = fiscal.destinatarios?.[document]?.inscricao_estadual;
    if (operation.nota.indicador_inscricao_estadual_destinatario === 1 && !/^\d{2,14}$/.test(registration ?? "")) {
        throw new InvoiceError("Informe a inscrição estadual deste destinatário em FOCUS_NFE_FISCAL_CONFIG.");
    }

    const products = items.map(item => {
        const fields = operation.produtos?.[item.product_id];
        if (!fields || !/^\d{8}$/.test(String(fields.codigo_ncm ?? "")) ||
            !/^\d{4}$/.test(String(fields.cfop ?? "")) ||
            !/^\d{2,3}$/.test(String(fields.icms_situacao_tributaria ?? "")) ||
            typeof fields.unidade_comercial !== "string") {
            throw new InvoiceError(`Configuração fiscal ausente para o produto ${item.product_id ?? "sem código"} (${ruleKey}).`);
        }
        if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0 || !item.product_name) {
            throw new InvoiceError("Há itens inválidos no pedido.");
        }
        const unit = cents(item.unit_price);
        return { item, fields, unit, gross: unit * item.quantity };
    });
    const subtotal = products.reduce((sum, product) => sum + product.gross, 0);
    const freight = cents(order.shipping);
    const discount = cents(order.discount_amount ?? 0);
    const total = cents(order.total);
    if (!Number.isSafeInteger(subtotal) || subtotal <= 0 || discount > subtotal ||
        subtotal !== cents(order.subtotal) || subtotal + freight - discount !== total) {
        throw new InvoiceError("Os totais do pedido não fecham. Revise os itens, o frete e o desconto.");
    }

    let grossSoFar = 0;
    return {
        ...fiscal.emitente,
        ...operation.nota,
        cnpj_emitente: fiscal.emitente.cnpj_emitente,
        uf_emitente: fiscal.emitente.uf_emitente,
        data_emissao: new Date().toISOString(),
        nome_destinatario: order.customer_name,
        inscricao_estadual_destinatario: operation.nota.indicador_inscricao_estadual_destinatario === 1 ? registration : undefined,
        cpf_destinatario: documentType === "cpf" ? document : undefined,
        cnpj_destinatario: documentType === "cnpj" ? document : undefined,
        logradouro_destinatario: address.street,
        numero_destinatario: address.number,
        complemento_destinatario: address.complement,
        bairro_destinatario: address.neighborhood,
        municipio_destinatario: address.city,
        uf_destinatario: address.state,
        cep_destinatario: address.postalCode.replace(/\D/g, ""),
        telefone_destinatario: request.customer_phone,
        email_destinatario: order.customer_email,
        valor_produtos: subtotal / 100,
        valor_frete: freight / 100,
        valor_desconto: discount / 100,
        valor_total: total / 100,
        items: products.map(({ item, fields, unit, gross }, index) => {
            const previous = grossSoFar;
            grossSoFar += gross;
            const share = (amount: number) =>
                (Math.round(amount * grossSoFar / subtotal) - Math.round(amount * previous / subtotal)) / 100;
            return {
                ...fields,
                numero_item: index + 1,
                codigo_produto: item.product_id,
                descricao: item.product_name,
                quantidade_comercial: item.quantity,
                valor_unitario_comercial: unit / 100,
                quantidade_tributavel: item.quantity,
                valor_unitario_tributavel: unit / 100,
                valor_bruto: gross / 100,
                valor_frete: share(freight),
                valor_desconto: share(discount),
            };
        }),
    };
}

export async function consultOrderInvoice(orderId: string) {
    if (!process.env.FOCUS_NFE_TOKEN?.trim()) return null;
    const invoice = await lookup(referenceFor(orderId));
    if (!invoice) return null;
    return {
        status: invoice.status,
        danfeUrl: invoice.status === "autorizado" ? documentUrl(invoice.caminho_danfe) : null,
        xmlUrl: invoice.status === "autorizado" ? documentUrl(invoice.caminho_xml_nota_fiscal) : null,
    };
}

export async function ensureOrderInvoice(orderId: string, consultOnly = false, shippingIssuer?: string) {
    const fiscal = config();
    if (shippingIssuer && fiscal.emitente.cnpj_emitente !== shippingIssuer) {
        throw new InvoiceError("O CNPJ do emitente da NF-e diverge do remetente no Melhor Envio.");
    }
    const reference = referenceFor(orderId);
    let invoice = await lookup(reference);

    if (!invoice && consultOnly) return { authorized: false as const };

    if (!invoice) {
        const payload = await invoicePayload(createAdminClient(), orderId, fiscal);
        try {
            invoice = await focusNfeRequest<FocusInvoice>(`/v2/nfe?ref=${reference}`, {
                method: "POST",
                body: JSON.stringify(payload),
            });
        } catch (error) {
            const status = error instanceof FocusNfeError ? error.status : null;
            const ambiguous = status === null || status === 409 || status >= 500;
            if (ambiguous || status === 422) {
                invoice = await lookup(reference).catch(() => null);
                if (!invoice && ambiguous) return { authorized: false as const };
            }
            if (!invoice) {
                throw new InvoiceError(`A Focus recusou a solicitação (HTTP ${status}). Confira os dados no painel fiscal.`, 502);
            }
        }
    }

    if (invoice.ref !== reference || invoice.cnpj_emitente !== fiscal.emitente.cnpj_emitente) {
        throw new InvoiceError("A Focus retornou dados fiscais divergentes do pedido.", 502);
    }
    if (invoice.status === "processando_autorizacao") return { authorized: false as const };
    const accessKey = invoice.chave_nfe?.replace(/^NFe/, "");
    if (invoice.status !== "autorizado" || !accessKey || !/^\d{44}$/.test(accessKey)) {
        throw new InvoiceError(`A NF-e está com status ${invoice.status || "indisponível"}. Confira o pedido na Focus.`);
    }

    if (getFocusNfeEnvironment() === "producao") {
        const db = createAdminClient();
        const { data, error } = await db.from("orders").update({ nfe_access_key: accessKey })
            .eq("id", orderId).eq("status", "paid").is("nfe_access_key", null).select("id").maybeSingle();
        if (error) throw new InvoiceError("A nota foi autorizada, mas não foi possível salvar a chave. Atualize o pedido.", 503);
        if (!data) {
            const current = await db.from("orders").select("status,nfe_access_key").eq("id", orderId).maybeSingle();
            if (current.error || current.data?.status !== "paid" || current.data.nfe_access_key !== accessKey) {
                throw new InvoiceError("O pedido mudou enquanto a NF-e era autorizada. Atualize o pedido.");
            }
        }
    }

    return { authorized: true as const };
}

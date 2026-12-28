import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { AlertCircle, CheckCircle2, Eraser, MapPin, ShieldCheck } from "lucide-react";
import { anamnesisContext, submitAnamnesis, kindLabel, type AnamnesisKind } from "@/lib/anamnese";

const CONDITIONS = [
  ["diabetes", "Diabetes"], ["hepatitis_hiv", "Hepatite/HIV ou doenca transmissivel pelo sangue"],
  ["immunosuppression", "Imunidade baixa / tratamento que baixa imunidade"], ["epilepsy", "Epilepsia/convulsoes"],
  ["heart", "Problema cardiaco"], ["hypertension", "Pressao alta"], ["asthma", "Asma"],
  ["bleeding", "Problema de coagulacao/sangramento"], ["keloid", "Queloide/cicatrizacao anormal"],
  ["skin_disease", "Doenca de pele no local"], ["pregnancy", "Gestante ou lactante"],
  ["cancer_treatment", "Tratamento oncologico"], ["isotretinoin", "Uso recente de isotretinoina (Roacutan)"],
  ["anticoagulant", "Uso de anticoagulante"], ["recent_surgery", "Cirurgia/procedimento recente"],
] as const;

const QUICK = [
  ["changed_medication", "Comecou, parou ou trocou algum remedio?"],
  ["changed_illness", "Teve doenca, infeccao, febre ou novo diagnostico?"],
  ["changed_allergy", "Descobriu alguma alergia nova?"],
  ["pregnancy", "Esta gestante ou amamentando?"],
  ["alcohol_24h", "Bebeu alcool ou usou droga recreativa nas ultimas 24h?"],
  ["skin_injury", "A pele do local esta lesionada, queimada, irritada ou muito bronzeada?"],
  ["previous_reaction", "Teve reacao na tatuagem/cicatrizacao anterior?"],
] as const;

function SignaturePad({ onChange }: { onChange: (v: string) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const canvas = ref.current; if (!canvas) return;
    const ratio = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(600, Math.floor(rect.width * ratio));
    canvas.height = Math.floor(180 * ratio);
    const ctx = canvas.getContext("2d"); if (!ctx) return;
    ctx.scale(ratio, ratio); ctx.lineWidth = 2.4; ctx.lineCap = "round"; ctx.strokeStyle = "#111827";
  }, []);
  const point = (e: React.PointerEvent) => {
    const rect = ref.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const start = (e: React.PointerEvent) => {
    drawing.current = true; last.current = point(e);
    ref.current?.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    if (!drawing.current || !last.current) return;
    const p = point(e); const ctx = ref.current?.getContext("2d"); if (!ctx) return;
    ctx.beginPath(); ctx.moveTo(last.current.x, last.current.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    last.current = p;
  };
  const end = () => {
    drawing.current = false; last.current = null;
    if (ref.current) onChange(ref.current.toDataURL("image/png"));
  };
  const clear = () => {
    const canvas = ref.current; const ctx = canvas?.getContext("2d");
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    onChange("");
  };
  return (
    <div className="space-y-2">
      <canvas ref={ref} onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
        className="h-[180px] w-full touch-none rounded-xl border-2 border-dashed border-border bg-white" aria-label="Quadro de assinatura" />
      <Button type="button" variant="outline" size="sm" onClick={clear}><Eraser className="mr-2 h-4 w-4" />Limpar assinatura</Button>
    </div>
  );
}

const YesNo = ({ label, value, onChange }: { label: string; value: boolean | null; onChange: (v: boolean) => void }) => (
  <div className="flex items-center justify-between gap-3 rounded-xl border p-3">
    <span className="text-sm font-medium">{label}</span>
    <div className="flex shrink-0 gap-2">
      {[true, false].map((v) => (
        <Button key={String(v)} type="button" size="sm" variant={value === v ? "default" : "outline"}
          className="min-w-14" onClick={() => onChange(v)}>{v ? "Sim" : "Nao"}</Button>
      ))}
    </div>
  </div>
);

export default function AnamnesisForm() {
  const { token } = useParams();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [context, setContext] = useState<any>(null);
  const [success, setSuccess] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);
  const [geo, setGeo] = useState<any>(null);
  const [geoMsg, setGeoMsg] = useState("");
  const [form, setForm] = useState<any>({
    full_name: "", whatsapp: "", instagram: "", birth_date: "", cpf: "", signed_name: "",
    discovery_source: "", emergency_name: "", emergency_phone: "", conditions: [] as string[],
    conditions_reviewed: false, has_allergies: null, allergies: "", uses_medication: null,
    medications: "", other_health: "", anesthetic_cream: false, recent_procedures: "",
    changed_medication: null, changed_illness: null, changed_allergy: null, pregnancy: null,
    alcohol_24h: null, skin_injury: null, previous_reaction: null, changes_detail: "",
    accept_truth: false, accept_risks: false, accept_privacy: false, accept_image: null,
    guardian_name: "", guardian_cpf: "", guardian_consent: false, signature_data_url: "",
    project_label: "", project_location: "",
  });
  const set = (key: string, value: unknown) => setForm((p: any) => ({ ...p, [key]: value }));
  const kind: AnamnesisKind = context?.required_kind || "full";
  const age = form.birth_date ? Math.floor((Date.now() - +new Date(`${form.birth_date}T12:00:00`)) / 31557600000) : null;

  useEffect(() => {
    if (!token) { setError("Solicite ao estudio seu link unico de anamnese."); setLoading(false); return; }
    anamnesisContext(token).then((ctx) => {
      setContext(ctx);
      setForm((p: any) => ({ ...p, project_label: ctx.project_label || "", project_location: ctx.project_location || "" }));
    }).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, [token]);

  const shareGeo = () => {
    if (!navigator.geolocation) { setGeoMsg("Localizacao nao disponivel neste aparelho."); return; }
    navigator.geolocation.getCurrentPosition((pos) => {
      setGeo({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy_m: pos.coords.accuracy });
      setGeoMsg("Localizacao aproximada anexada (coordenadas arredondadas no servidor).");
    }, () => setGeoMsg("Sem problema: localizacao nao compartilhada."), { enableHighAccuracy: false, timeout: 8000 });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (!token) return;
    setSubmitting(true); setError("");
    try {
      const result = await submitAnamnesis(token, form, {
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        language: navigator.language,
        device: { platform: navigator.platform, screen: `${window.screen.width}x${window.screen.height}`, touch: navigator.maxTouchPoints > 0 },
        geo_consent: Boolean(geo), geo_approx: geo,
      });
      setSuccess(result);
      window.scrollTo({ top: 0 });
    } catch (err: any) { setError(err.message || "Erro ao enviar."); }
    finally { setSubmitting(false); }
  };

  if (loading) return <div className="flex min-h-[100dvh] items-center justify-center bg-background"><div className="h-12 w-12 animate-spin rounded-full border-b-2 border-t-2 border-primary" /></div>;
  if (!context && error) return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background p-4 text-foreground">
      <div className="w-full max-w-md space-y-3 rounded-2xl border bg-card p-8 text-center shadow-xl">
        <AlertCircle className="mx-auto h-14 w-14 text-destructive" /><h1 className="text-xl font-bold">{error}</h1>
        <p className="text-sm text-muted-foreground">Links antigos por cliente nao valem mais: agora cada ficha usa link unico, com expiracao e uso unico.</p>
      </div>
    </div>
  );
  if (success) return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background p-4 text-foreground">
      <div className="w-full max-w-md space-y-4 rounded-2xl border bg-card p-8 text-center shadow-xl">
        <CheckCircle2 className="mx-auto h-16 w-16 text-primary" />
        <h1 className="text-2xl font-bold">Ficha enviada!</h1>
        <p className="text-sm text-muted-foreground">Seu perfil foi atualizado sem duplicar cadastro. O registro ficou salvo como versao {success.version}, com assinatura, data/hora e hash de integridade.</p>
        <p className="break-all rounded-xl bg-muted p-3 text-[11px]">Hash: {success.content_hash}</p>
        <p className="text-xs text-muted-foreground">Avise o estudio no WhatsApp que concluiu. Ate a sessao!</p>
      </div>
    </div>
  );

  return (
    <main className="min-h-[100dvh] bg-background px-3 py-6 text-foreground sm:px-6 sm:py-10">
      <div className="mx-auto max-w-2xl space-y-5">
        <header className="space-y-2 text-center">
          <h1 className="text-2xl font-bold sm:text-3xl">Anamnese e Termo</h1>
          <p className="text-sm text-muted-foreground">{context.first_name ? `Ola, ${context.first_name}. ` : ""}{kindLabel(kind)} · {context.reason}</p>
          <p className="mx-auto flex max-w-xl items-start justify-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            Saude e dado sensivel: detalhes ficam restritos ao Luiz. O Gabriel ve apenas se a ficha esta pendente ou concluida.
          </p>
        </header>

        <form onSubmit={submit} className="space-y-8 rounded-2xl border bg-card p-4 shadow-xl sm:p-8">
          {error && <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm font-medium text-destructive">{error}</div>}

          <section className="space-y-4">
            <h2 className="border-b pb-2 text-lg font-bold">1. Seus dados</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2"><Label>Nome completo *</Label><Input required autoComplete="name" value={form.full_name} onChange={(e) => set("full_name", e.target.value)} /></div>
              <div className="space-y-2"><Label>WhatsApp com DDD *</Label><Input required inputMode="tel" autoComplete="tel" placeholder="(14) 99999-9999" value={form.whatsapp} onChange={(e) => set("whatsapp", e.target.value)} /></div>
              <div className="space-y-2"><Label>Instagram</Label><Input placeholder="@seuusuario" value={form.instagram} onChange={(e) => set("instagram", e.target.value)} /></div>
              <div className="space-y-2"><Label>Data de nascimento *</Label><Input required type="date" value={form.birth_date} onChange={(e) => set("birth_date", e.target.value)} /></div>
              <div className="space-y-2"><Label>CPF *</Label><Input required inputMode="numeric" placeholder="000.000.000-00" value={form.cpf} onChange={(e) => set("cpf", e.target.value)} /></div>
              <div className="space-y-2"><Label>Projeto</Label><Input placeholder="Ex.: fechamento de braco" value={form.project_label} onChange={(e) => set("project_label", e.target.value)} /></div>
              <div className="space-y-2"><Label>Local do corpo</Label><Input placeholder="Ex.: antebraco esquerdo" value={form.project_location} onChange={(e) => set("project_location", e.target.value)} /></div>
              {kind === "full" && <div className="space-y-2 sm:col-span-2"><Label>Como conheceu meu trabalho?</Label><Input value={form.discovery_source} onChange={(e) => set("discovery_source", e.target.value)} /></div>}
            </div>
            {age !== null && age < 18 && (
              <div className="space-y-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
                <p className="text-sm font-bold">Menor de 18 anos: responsavel legal obrigatorio</p>
                <Input placeholder="Nome completo do responsavel" value={form.guardian_name} onChange={(e) => set("guardian_name", e.target.value)} />
                <Input inputMode="numeric" placeholder="CPF do responsavel" value={form.guardian_cpf} onChange={(e) => set("guardian_cpf", e.target.value)} />
                <label className="flex gap-3 text-sm"><Checkbox checked={form.guardian_consent} onCheckedChange={(v) => set("guardian_consent", Boolean(v))} />Sou responsavel legal e autorizo o procedimento e o tratamento destes dados.</label>
              </div>
            )}
          </section>

          {kind === "quick" ? (
            <section className="space-y-3">
              <h2 className="border-b pb-2 text-lg font-bold">2. Mudou alguma coisa?</h2>
              {QUICK.map(([key, label]) => <YesNo key={key} label={label} value={form[key]} onChange={(v) => set(key, v)} />)}
              <div className="space-y-2"><Label>Se respondeu sim, descreva</Label><Textarea value={form.changes_detail} onChange={(e) => set("changes_detail", e.target.value)} /></div>
            </section>
          ) : (
            <section className="space-y-5">
              <h2 className="border-b pb-2 text-lg font-bold">2. Saude</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {CONDITIONS.map(([key, label]) => (
                  <label key={key} className="flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm">
                    <Checkbox checked={form.conditions.includes(key)} onCheckedChange={(v) =>
                      set("conditions", v ? [...form.conditions, key] : form.conditions.filter((c: string) => c !== key))} />
                    {label}
                  </label>
                ))}
              </div>
              <label className="flex gap-3 rounded-xl bg-muted/40 p-3 text-sm font-medium">
                <Checkbox checked={form.conditions_reviewed} onCheckedChange={(v) => set("conditions_reviewed", Boolean(v))} />
                Revisei a lista acima e marquei tudo que se aplica a mim.
              </label>
              <YesNo label="Tem alguma alergia?" value={form.has_allergies} onChange={(v) => set("has_allergies", v)} />
              {form.has_allergies && <Textarea placeholder="Medicamentos, pigmentos, latex, anestesicos, cosmeticos, alimentos..." value={form.allergies} onChange={(e) => set("allergies", e.target.value)} />}
              <YesNo label="Usa medicamento continuo ou recente?" value={form.uses_medication} onChange={(v) => set("uses_medication", v)} />
              {form.uses_medication && <Textarea placeholder="Quais medicamentos e doses?" value={form.medications} onChange={(e) => set("medications", e.target.value)} />}
              <div className="space-y-2"><Label>Procedimentos/cirurgias recentes ou outro ponto de saude</Label>
                <Textarea value={form.other_health} onChange={(e) => set("other_health", e.target.value)} /></div>
              <label className="flex gap-3 text-sm"><Checkbox checked={form.anesthetic_cream} onCheckedChange={(v) => set("anesthetic_cream", Boolean(v))} />
                Pretendo usar pomada anestesica (avisar o Luiz antes; pode alterar tempo/pele).</label>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2"><Label>Contato de emergencia (nome) *</Label><Input value={form.emergency_name} onChange={(e) => set("emergency_name", e.target.value)} /></div>
                <div className="space-y-2"><Label>Telefone de emergencia *</Label><Input inputMode="tel" value={form.emergency_phone} onChange={(e) => set("emergency_phone", e.target.value)} /></div>
              </div>
            </section>
          )}

          <section className="space-y-4">
            <h2 className="border-b pb-2 text-lg font-bold">3. Termo e aceites separados</h2>
            <div className="max-h-64 space-y-3 overflow-y-auto rounded-xl border bg-muted/30 p-4 text-sm leading-relaxed">
              {String(context.terms_text || "").split("\n\n").map((p: string, i: number) => <p key={i}>{p}</p>)}
            </div>
            {[
              ["accept_truth", "Declaro que minhas respostas de saude sao verdadeiras e completas."],
              ["accept_risks", "Li e aceito os riscos, cuidados e o consentimento do procedimento/projeto informado."],
              ["accept_privacy", "Autorizo o tratamento dos meus dados pessoais e de saude para cadastro, seguranca, historico e contato (LGPD)."],
            ].map(([key, label]) => (
              <label key={key} className="flex gap-3 rounded-xl border p-3 text-sm font-medium">
                <Checkbox checked={form[key]} onCheckedChange={(v) => set(key, Boolean(v))} />{label}
              </label>
            ))}
            <YesNo label="Autoriza foto/video da tatuagem para portfolio/redes? (opcional)" value={form.accept_image} onChange={(v) => set("accept_image", v)} />
          </section>

          <section className="space-y-4">
            <h2 className="border-b pb-2 text-lg font-bold">4. Assinatura</h2>
            <div className="space-y-2"><Label>Digite seu nome completo para assinar *</Label>
              <Input value={form.signed_name} onChange={(e) => set("signed_name", e.target.value)} /></div>
            <SignaturePad onChange={(v) => set("signature_data_url", v)} />
            <div className="rounded-xl bg-muted/40 p-3 text-xs text-muted-foreground">
              <p>A trilha registra data/hora, fuso, IP, aparelho/navegador, versao dos termos e hash SHA-256 do conteudo. IP sozinho nao prova validade: ele compoe a prova de autoria/integridade.</p>
              <Button type="button" variant="outline" size="sm" className="mt-3" onClick={shareGeo}>
                <MapPin className="mr-2 h-4 w-4" />Compartilhar localizacao aproximada (opcional)
              </Button>
              {geoMsg && <p className="mt-2">{geoMsg}</p>}
            </div>
          </section>

          <Button type="submit" disabled={submitting} className="h-12 w-full text-base font-bold">
            {submitting ? "Enviando e gerando registro..." : "Assinar e enviar ficha"}
          </Button>
        </form>
      </div>
    </main>
  );
}

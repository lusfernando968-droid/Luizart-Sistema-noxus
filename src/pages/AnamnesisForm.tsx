import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { AlertCircle, CheckCircle2, Eraser, MapPin, ShieldCheck } from "lucide-react";
import { anamnesisContext, submitAnamnesis, kindLabel, type AnamnesisKind } from "@/lib/anamnese";
import { firstAnamnesisErrorField, validateAnamnesisForm, type AnamnesisFieldErrors } from "@/lib/anamneseValidation";
import { useToast } from "@/components/ui/use-toast";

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

function SignaturePad({ onChange, invalid = false }: { onChange: (v: string) => void; invalid?: boolean }) {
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
      <canvas ref={ref} id="anamnese-signature_data_url" tabIndex={-1} onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
        className={`h-[180px] w-full touch-none rounded-xl border-2 border-dashed bg-white outline-none ${invalid ? "border-destructive ring-4 ring-destructive/20" : "border-border"}`}
        aria-label="Quadro de assinatura" aria-invalid={invalid} aria-describedby={invalid ? "anamnese-signature_data_url-error" : undefined} />
      <Button type="button" variant="outline" size="sm" onClick={clear}><Eraser className="mr-2 h-4 w-4" />Limpar assinatura</Button>
    </div>
  );
}

const YesNo = ({ label, value, onChange, invalid = false }: { label: string; value: boolean | null; onChange: (v: boolean) => void; invalid?: boolean }) => (
  <div className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${invalid ? "border-destructive bg-destructive/5 ring-2 ring-destructive/20" : ""}`}>
    <span className="text-sm font-medium">{label}</span>
    <div className="flex shrink-0 gap-2">
      {[true, false].map((v) => (
        <Button key={String(v)} type="button" size="sm" variant={value === v ? "default" : "outline"}
          className="min-w-14" onClick={() => onChange(v)}>{v ? "Sim" : "Nao"}</Button>
      ))}
    </div>
  </div>
);

const FieldError = ({ field, errors }: { field: string; errors: AnamnesisFieldErrors }) =>
  errors[field] ? (
    <p id={`anamnese-${field}-error`} role="alert" className="flex items-start gap-1.5 text-sm font-semibold text-destructive">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{errors[field]}
    </p>
  ) : null;

const fieldClass = (invalid: boolean) =>
  invalid ? "border-destructive ring-2 ring-destructive/25 focus-visible:ring-destructive/40" : "";

export default function AnamnesisForm() {
  const { token } = useParams();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [context, setContext] = useState<any>(null);
  const [success, setSuccess] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<AnamnesisFieldErrors>({});
  const { toast } = useToast();
  const [geo, setGeo] = useState<any>(null);
  const [geoMsg, setGeoMsg] = useState("");
  const [form, setForm] = useState<any>({
    full_name: "", whatsapp: "", instagram: "", birth_date: "", cpf: "", signed_name: "",
    discovery_source: "", emergency_name: "", emergency_phone: "", conditions: [] as string[],
    conditions_reviewed: false, has_allergies: null, allergies: "", uses_medication: null,
    medications: "", other_health: "", recent_procedures: "",
    changed_medication: null, changed_illness: null, changed_allergy: null, pregnancy: null,
    alcohol_24h: null, skin_injury: null, previous_reaction: null, changes_detail: "",
    accept_truth: false, accept_risks: false, accept_privacy: false, accept_image: null,
    guardian_name: "", guardian_cpf: "", guardian_consent: false, signature_data_url: "",
    project_label: "", project_location: "",
  });
  const set = (key: string, value: unknown) => {
    setForm((p: any) => ({ ...p, [key]: value }));
    setFieldErrors((p) => {
      if (!p[key]) return p;
      const next = { ...p };
      delete next[key];
      return next;
    });
  };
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

  const focusField = (field: string) => {
    window.setTimeout(() => {
      const wrapper = document.querySelector<HTMLElement>(`[data-anamnese-field="${field}"]`);
      if (!wrapper) return;
      wrapper.scrollIntoView({ behavior: "smooth", block: "center" });
      window.setTimeout(() => {
        wrapper.querySelector<HTMLElement>("input, textarea, button, canvas, [tabindex]")?.focus({ preventScroll: true });
      }, 350);
    }, 50);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (!token) return;
    const errors = validateAnamnesisForm(kind, form);
    const firstField = firstAnamnesisErrorField(errors);
    if (firstField) {
      setFieldErrors(errors);
      setError("");
      toast({
        variant: "destructive",
        title: "Falta preencher alguns campos",
        description: `${Object.keys(errors).length} campo(s) para corrigir. Comece por: ${errors[firstField]}`,
      });
      focusField(firstField);
      return;
    }
    setFieldErrors({});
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
    } catch (err: any) {
      const message = err.message || "Erro ao enviar.";
      setError(message);
      toast({ variant: "destructive", title: "Não foi possível enviar", description: message });
    }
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

        <form noValidate onSubmit={submit} className="space-y-8 rounded-2xl border bg-card p-4 shadow-xl sm:p-8">
          {error && <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm font-medium text-destructive">{error}</div>}

          <section className="space-y-4">
            <h2 className="border-b pb-2 text-lg font-bold">1. Seus dados</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div data-anamnese-field="full_name" className="scroll-mt-24 space-y-2 sm:col-span-2"><Label htmlFor="anamnese-full_name">Nome completo *</Label><Input id="anamnese-full_name" aria-invalid={Boolean(fieldErrors.full_name)} aria-describedby={fieldErrors.full_name ? "anamnese-full_name-error" : undefined} className={fieldClass(Boolean(fieldErrors.full_name))} autoComplete="name" value={form.full_name} onChange={(e) => set("full_name", e.target.value)} /><FieldError field="full_name" errors={fieldErrors} /></div>
              <div data-anamnese-field="whatsapp" className="scroll-mt-24 space-y-2"><Label htmlFor="anamnese-whatsapp">WhatsApp com DDD *</Label><Input id="anamnese-whatsapp" aria-invalid={Boolean(fieldErrors.whatsapp)} aria-describedby={fieldErrors.whatsapp ? "anamnese-whatsapp-error" : undefined} className={fieldClass(Boolean(fieldErrors.whatsapp))} inputMode="tel" autoComplete="tel" placeholder="(14) 99999-9999" value={form.whatsapp} onChange={(e) => set("whatsapp", e.target.value)} /><FieldError field="whatsapp" errors={fieldErrors} /></div>
              <div data-anamnese-field="instagram" className="scroll-mt-24 space-y-2"><Label htmlFor="anamnese-instagram">Instagram</Label><Input id="anamnese-instagram" aria-invalid={Boolean(fieldErrors.instagram)} aria-describedby={fieldErrors.instagram ? "anamnese-instagram-error" : undefined} className={fieldClass(Boolean(fieldErrors.instagram))} placeholder="@seuusuario" value={form.instagram} onChange={(e) => set("instagram", e.target.value)} /><FieldError field="instagram" errors={fieldErrors} /></div>
              <div data-anamnese-field="birth_date" className="min-w-0 scroll-mt-24 space-y-2"><Label htmlFor="anamnese-birth_date">Data de nascimento *</Label><Input id="anamnese-birth_date" aria-invalid={Boolean(fieldErrors.birth_date)} aria-describedby={fieldErrors.birth_date ? "anamnese-birth_date-error" : undefined} className={`${fieldClass(Boolean(fieldErrors.birth_date))} block w-full min-w-0 max-w-full appearance-none`} type="date" value={form.birth_date} onChange={(e) => set("birth_date", e.target.value)} /><FieldError field="birth_date" errors={fieldErrors} /></div>
              <div data-anamnese-field="cpf" className="scroll-mt-24 space-y-2"><Label htmlFor="anamnese-cpf">CPF *</Label><Input id="anamnese-cpf" aria-invalid={Boolean(fieldErrors.cpf)} aria-describedby={fieldErrors.cpf ? "anamnese-cpf-error" : undefined} className={fieldClass(Boolean(fieldErrors.cpf))} inputMode="numeric" placeholder="000.000.000-00" value={form.cpf} onChange={(e) => set("cpf", e.target.value)} /><FieldError field="cpf" errors={fieldErrors} /></div>
              {(form.project_label || form.project_location) && (
                <div className="rounded-xl border bg-muted/40 p-3 text-sm sm:col-span-2">
                  <p className="font-semibold">Projeto combinado no orçamento</p>
                  <p className="text-muted-foreground">{[form.project_label, form.project_location].filter(Boolean).join(" · ")}</p>
                  <p className="mt-1 text-xs text-muted-foreground">Confira se está correto. Se algo estiver diferente, avise o estúdio no WhatsApp antes de enviar.</p>
                </div>
              )}
              {kind === "full" && <div className="space-y-2 sm:col-span-2"><Label>Como conheceu meu trabalho?</Label><Input value={form.discovery_source} onChange={(e) => set("discovery_source", e.target.value)} /></div>}
            </div>
            {age !== null && age < 18 && (
              <div className="space-y-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
                <p className="text-sm font-bold">Menor de 18 anos: responsavel legal obrigatorio</p>
                <div data-anamnese-field="guardian_name" className="scroll-mt-24 space-y-2">
                  <Input id="anamnese-guardian_name" aria-invalid={Boolean(fieldErrors.guardian_name)} aria-describedby={fieldErrors.guardian_name ? "anamnese-guardian_name-error" : undefined} className={fieldClass(Boolean(fieldErrors.guardian_name))} placeholder="Nome completo do responsavel" value={form.guardian_name} onChange={(e) => set("guardian_name", e.target.value)} />
                  <FieldError field="guardian_name" errors={fieldErrors} />
                </div>
                <div data-anamnese-field="guardian_cpf" className="scroll-mt-24 space-y-2">
                  <Input id="anamnese-guardian_cpf" aria-invalid={Boolean(fieldErrors.guardian_cpf)} aria-describedby={fieldErrors.guardian_cpf ? "anamnese-guardian_cpf-error" : undefined} className={fieldClass(Boolean(fieldErrors.guardian_cpf))} inputMode="numeric" placeholder="CPF do responsavel" value={form.guardian_cpf} onChange={(e) => set("guardian_cpf", e.target.value)} />
                  <FieldError field="guardian_cpf" errors={fieldErrors} />
                </div>
                <div data-anamnese-field="guardian_consent" className="scroll-mt-24 space-y-2">
                  <label className={`flex gap-3 rounded-xl border p-3 text-sm ${fieldErrors.guardian_consent ? "border-destructive bg-destructive/5 ring-2 ring-destructive/20" : "border-transparent"}`}><Checkbox checked={form.guardian_consent} onCheckedChange={(v) => set("guardian_consent", Boolean(v))} />Sou responsavel legal e autorizo o procedimento e o tratamento destes dados.</label>
                  <FieldError field="guardian_consent" errors={fieldErrors} />
                </div>
              </div>
            )}
          </section>

          {kind === "quick" ? (
            <section className="space-y-3">
              <h2 className="border-b pb-2 text-lg font-bold">2. Mudou alguma coisa?</h2>
              {QUICK.map(([key, label]) => (
                <div key={key} data-anamnese-field={key} className="scroll-mt-24 space-y-2">
                  <YesNo label={label} value={form[key]} invalid={Boolean(fieldErrors[key])} onChange={(v) => set(key, v)} />
                  <FieldError field={key} errors={fieldErrors} />
                </div>
              ))}
              <div data-anamnese-field="changes_detail" className="scroll-mt-24 space-y-2"><Label htmlFor="anamnese-changes_detail">Se respondeu sim, descreva</Label><Textarea id="anamnese-changes_detail" aria-invalid={Boolean(fieldErrors.changes_detail)} aria-describedby={fieldErrors.changes_detail ? "anamnese-changes_detail-error" : undefined} className={fieldClass(Boolean(fieldErrors.changes_detail))} value={form.changes_detail} onChange={(e) => set("changes_detail", e.target.value)} /><FieldError field="changes_detail" errors={fieldErrors} /></div>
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
              <div data-anamnese-field="conditions_reviewed" className="scroll-mt-24 space-y-2">
                <label className={`flex gap-3 rounded-xl border p-3 text-sm font-medium ${fieldErrors.conditions_reviewed ? "border-destructive bg-destructive/5 ring-2 ring-destructive/20" : "border-transparent bg-muted/40"}`}>
                  <Checkbox checked={form.conditions_reviewed} onCheckedChange={(v) => set("conditions_reviewed", Boolean(v))} />
                  Revisei a lista acima e marquei tudo que se aplica a mim.
                </label>
                <FieldError field="conditions_reviewed" errors={fieldErrors} />
              </div>
              <div data-anamnese-field="has_allergies" className="scroll-mt-24 space-y-2">
                <YesNo label="Tem alguma alergia?" value={form.has_allergies} invalid={Boolean(fieldErrors.has_allergies)} onChange={(v) => set("has_allergies", v)} />
                <FieldError field="has_allergies" errors={fieldErrors} />
              </div>
              {form.has_allergies && (
                <div data-anamnese-field="allergies" className="scroll-mt-24 space-y-2">
                  <Textarea id="anamnese-allergies" aria-invalid={Boolean(fieldErrors.allergies)} aria-describedby={fieldErrors.allergies ? "anamnese-allergies-error" : undefined} className={fieldClass(Boolean(fieldErrors.allergies))} placeholder="Medicamentos, pigmentos, latex, anestesicos, cosmeticos, alimentos..." value={form.allergies} onChange={(e) => set("allergies", e.target.value)} />
                  <FieldError field="allergies" errors={fieldErrors} />
                </div>
              )}
              <div data-anamnese-field="uses_medication" className="scroll-mt-24 space-y-2">
                <YesNo label="Usa medicamento continuo ou recente?" value={form.uses_medication} invalid={Boolean(fieldErrors.uses_medication)} onChange={(v) => set("uses_medication", v)} />
                <FieldError field="uses_medication" errors={fieldErrors} />
              </div>
              {form.uses_medication && (
                <div data-anamnese-field="medications" className="scroll-mt-24 space-y-2">
                  <Textarea id="anamnese-medications" aria-invalid={Boolean(fieldErrors.medications)} aria-describedby={fieldErrors.medications ? "anamnese-medications-error" : undefined} className={fieldClass(Boolean(fieldErrors.medications))} placeholder="Quais medicamentos e doses?" value={form.medications} onChange={(e) => set("medications", e.target.value)} />
                  <FieldError field="medications" errors={fieldErrors} />
                </div>
              )}
              <div className="space-y-2"><Label>Procedimentos/cirurgias recentes ou outro ponto de saude</Label>
                <Textarea value={form.other_health} onChange={(e) => set("other_health", e.target.value)} /></div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div data-anamnese-field="emergency_name" className="scroll-mt-24 space-y-2"><Label htmlFor="anamnese-emergency_name">Contato de emergencia (nome) *</Label><Input id="anamnese-emergency_name" aria-invalid={Boolean(fieldErrors.emergency_name)} aria-describedby={fieldErrors.emergency_name ? "anamnese-emergency_name-error" : undefined} className={fieldClass(Boolean(fieldErrors.emergency_name))} value={form.emergency_name} onChange={(e) => set("emergency_name", e.target.value)} /><FieldError field="emergency_name" errors={fieldErrors} /></div>
                <div data-anamnese-field="emergency_phone" className="scroll-mt-24 space-y-2"><Label htmlFor="anamnese-emergency_phone">Telefone de emergencia *</Label><Input id="anamnese-emergency_phone" aria-invalid={Boolean(fieldErrors.emergency_phone)} aria-describedby={fieldErrors.emergency_phone ? "anamnese-emergency_phone-error" : undefined} className={fieldClass(Boolean(fieldErrors.emergency_phone))} inputMode="tel" value={form.emergency_phone} onChange={(e) => set("emergency_phone", e.target.value)} /><FieldError field="emergency_phone" errors={fieldErrors} /></div>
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
              <div key={key} data-anamnese-field={key} className="scroll-mt-24 space-y-2">
                <label className={`flex gap-3 rounded-xl border p-3 text-sm font-medium ${fieldErrors[key] ? "border-destructive bg-destructive/5 ring-2 ring-destructive/20" : ""}`}>
                  <Checkbox checked={form[key]} onCheckedChange={(v) => set(key, Boolean(v))} />{label}
                </label>
                <FieldError field={key} errors={fieldErrors} />
              </div>
            ))}
            <div data-anamnese-field="accept_image" className="scroll-mt-24 space-y-2">
              <YesNo label="Autoriza foto/video da tatuagem para portfolio/redes? (opcional)" value={form.accept_image} invalid={Boolean(fieldErrors.accept_image)} onChange={(v) => set("accept_image", v)} />
              <FieldError field="accept_image" errors={fieldErrors} />
            </div>
          </section>

          <section className="space-y-4">
            <h2 className="border-b pb-2 text-lg font-bold">4. Assinatura</h2>
            <div data-anamnese-field="signed_name" className="scroll-mt-24 space-y-2">
              <Label htmlFor="anamnese-signed_name">Digite seu nome completo para assinar *</Label>
              <Input id="anamnese-signed_name" aria-invalid={Boolean(fieldErrors.signed_name)} aria-describedby={fieldErrors.signed_name ? "anamnese-signed_name-error" : undefined} className={fieldClass(Boolean(fieldErrors.signed_name))} value={form.signed_name} onChange={(e) => set("signed_name", e.target.value)} />
              <FieldError field="signed_name" errors={fieldErrors} />
            </div>
            <div data-anamnese-field="signature_data_url" className="scroll-mt-24 space-y-2">
              <SignaturePad invalid={Boolean(fieldErrors.signature_data_url)} onChange={(v) => set("signature_data_url", v)} />
              <FieldError field="signature_data_url" errors={fieldErrors} />
            </div>
            <div className="rounded-xl bg-muted/40 p-3 text-xs text-muted-foreground">
              <p>A trilha registra data/hora, fuso, IP, aparelho/navegador, versao dos termos e hash SHA-256 do conteudo. IP sozinho nao prova validade: ele compoe a prova de autoria/integridade.</p>
              <Button type="button" variant="outline" size="sm" className="mt-3" onClick={shareGeo}>
                <MapPin className="mr-2 h-4 w-4" />Compartilhar localizacao aproximada (opcional)
              </Button>
              {geoMsg && <p className="mt-2">{geoMsg}</p>}
            </div>
          </section>

          {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm font-semibold text-destructive"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
          <Button type="submit" disabled={submitting} className="h-12 w-full text-base font-bold">
            {submitting ? "Enviando e gerando registro..." : "Assinar e enviar ficha"}
          </Button>
        </form>
      </div>
    </main>
  );
}

"use client";

import * as React from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import { requestDemo } from "@/features/platform/server/demoActions";
import {
  CITIES,
  DEMO_SLOTS,
  DEMO_TYPES,
  demoChoiceIssues,
  isValidRoPhone,
  onsiteAvailable,
  SLOT_LABEL,
  todayBucharest,
  type DemoType,
} from "@/features/platform/demoSchema";
import { NMButton } from "@/components/nm/button";
import { NMCombobox } from "@/components/nm/combobox";
import { NMField, NMInput, NMLabel, NMTextarea } from "@/components/nm/input";
import { NMPhoneInput } from "@/components/nm/phone-input";
import {
  DemoDatePicker,
  MAX_DATES,
} from "@/components/features/platform/DemoDatePicker";
import { cn } from "@/lib/utils";

// Public demo-request form (TASK-116). Validation is RHF + zod (shared rules
// in demoSchema — the server re-validates the same). The contact block is
// always required; the demo type decides what else is: nothing for the
// access link, days + hour slots for online, address + days for on-site
// (București only). The `website` field is a honeypot: visually hidden,
// ignored by humans, filled by bots.

const schema = z
  .object({
    practiceName: z.string().trim().min(2, "Introduceți numele cabinetului.").max(255),
    contactName: z.string().trim().min(2, "Introduceți persoana de contact.").max(160),
    email: z.email("Adresă de e-mail invalidă.").max(255),
    phone: z
      .string()
      .refine(isValidRoPhone, "Număr de telefon invalid (ex.: 0722 123 456)."),
    city: z.enum(CITIES),
    demoType: z.enum(DEMO_TYPES),
    address: z.string().max(300),
    preferredDates: z.array(z.string()).max(MAX_DATES),
    preferredSlots: z.array(z.enum(DEMO_SLOTS)),
    message: z.string().max(2000).optional(),
    website: z.string().max(0).optional(),
  })
  .superRefine((v, ctx) => {
    for (const issue of demoChoiceIssues(v, todayBucharest())) {
      ctx.addIssue({ code: "custom", path: [issue.field], message: issue.message });
    }
  });

type Values = z.infer<typeof schema>;

const TYPE_OPTIONS: { value: DemoType; title: string; body: string }[] = [
  {
    value: "link",
    title: "Doar linkul de acces",
    body: "Primiți pe e-mail acces la un cabinet demo, cu pacienți și programări fictive. Îl explorați singur, când vă convine.",
  },
  {
    value: "online",
    title: "Demonstrație online",
    body: "O oră într-un apel video, cu cineva din echipă. Primiți linkul de acces la cabinetul demo și linkul apelului video.",
  },
  {
    value: "onsite",
    title: "Demonstrație la cabinet",
    body: "Venim la cabinetul dumneavoastră. Primiți și linkul de acces la cabinetul demo.",
  },
];

const DONE_MESSAGE: Record<DemoType, string> = {
  link: "Cererea a fost trimisă. Vă trimitem pe e-mail linkul de acces la cabinetul demo.",
  online:
    "Cererea a fost trimisă. Vă trimitem pe e-mail linkul de acces la cabinetul demo, iar după ce confirmăm ziua și ora, și linkul apelului video.",
  onsite:
    "Cererea a fost trimisă. Vă trimitem pe e-mail linkul de acces la cabinetul demo și vă contactăm ca să confirmăm ziua vizitei.",
};

export function DemoRequestForm() {
  const [state, setState] = React.useState<"open" | "busy" | "done" | "error">(
    "open",
  );
  const [serverError, setServerError] = React.useState("");
  const [sentType, setSentType] = React.useState<DemoType>("link");

  const {
    register,
    control,
    handleSubmit,
    setValue,
    getValues,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    mode: "onBlur",
    defaultValues: {
      practiceName: "",
      contactName: "",
      email: "",
      phone: "",
      city: "București",
      demoType: "link",
      address: "",
      preferredDates: [],
      preferredSlots: [],
      message: "",
      website: "",
    },
  });

  const city = useWatch({ control, name: "city" });
  const demoType = useWatch({ control, name: "demoType" });
  const onsiteOk = onsiteAvailable(city);

  // Leaving București while "la cabinet" is picked: fall back to online,
  // which needs the same days.
  React.useEffect(() => {
    if (!onsiteOk && getValues("demoType") === "onsite") {
      setValue("demoType", "online");
    }
  }, [onsiteOk, getValues, setValue]);

  if (state === "done") {
    return (
      <div className="border border-border-muted bg-card p-6">
        <p className="text-sm text-foreground">{DONE_MESSAGE[sentType]}</p>
      </div>
    );
  }

  async function onSubmit(v: Values) {
    setState("busy");
    setServerError("");
    const result = await requestDemo({
      practiceName: v.practiceName,
      contactName: v.contactName,
      email: v.email,
      phone: v.phone,
      city: v.city,
      demoType: v.demoType,
      address: v.demoType === "onsite" ? v.address : undefined,
      preferredDates: v.demoType === "link" ? [] : v.preferredDates,
      preferredSlots: v.demoType === "online" ? v.preferredSlots : [],
      message: v.message || undefined,
      website: v.website || undefined,
    });
    if (!result.ok) {
      setServerError(result.message);
      setState("error");
      return;
    }
    setSentType(v.demoType);
    setState("done");
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-4">
      <NMField
        label="Numele cabinetului"
        htmlFor="demo-practice"
        error={errors.practiceName?.message}
      >
        <NMInput id="demo-practice" {...register("practiceName")} />
      </NMField>

      <div className="grid gap-4 sm:grid-cols-2">
        <NMField
          label="Persoana de contact"
          htmlFor="demo-name"
          error={errors.contactName?.message}
        >
          <NMInput id="demo-name" {...register("contactName")} />
        </NMField>
        <NMField label="Email" htmlFor="demo-email" error={errors.email?.message}>
          <NMInput id="demo-email" type="email" {...register("email")} />
        </NMField>
        <NMField label="Telefon" htmlFor="demo-phone" error={errors.phone?.message}>
          <Controller
            control={control}
            name="phone"
            render={({ field, fieldState }) => (
              <NMPhoneInput
                id="demo-phone"
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                aria-invalid={fieldState.invalid || undefined}
              />
            )}
          />
        </NMField>
        <NMField label="Oraș" htmlFor="demo-city" error={errors.city?.message}>
          <Controller
            control={control}
            name="city"
            render={({ field, fieldState }) => (
              <NMCombobox
                id="demo-city"
                options={CITIES}
                value={field.value}
                onChange={field.onChange}
                placeholder="Selectați orașul"
                searchPlaceholder="Căutați orașul…"
                aria-invalid={fieldState.invalid || undefined}
              />
            )}
          />
        </NMField>
      </div>

      <fieldset className="grid gap-2">
        <legend className="mb-2">
          <NMLabel>Cum vreți să vedeți NeuralMed?</NMLabel>
        </legend>
        {TYPE_OPTIONS.map((o) => {
          const disabled = o.value === "onsite" && !onsiteOk;
          return (
            <label
              key={o.value}
              className={cn(
                "flex items-start gap-3 border border-border bg-card p-4 transition-colors duration-150",
                "has-checked:border-primary has-focus-visible:outline has-focus-visible:outline-1 has-focus-visible:outline-ring",
                disabled ? "cursor-default opacity-60" : "cursor-pointer hover:border-primary",
              )}
            >
              <input
                type="radio"
                value={o.value}
                disabled={disabled}
                className="mt-1 accent-primary"
                {...register("demoType")}
              />
              <span className="grid gap-1">
                <span className="text-sm text-foreground">{o.title}</span>
                <span className="text-xs text-muted-foreground">
                  {disabled
                    ? "Deocamdată doar în București. Din alte orașe, alegeți demonstrația online."
                    : o.body}
                </span>
              </span>
            </label>
          );
        })}
        {errors.demoType?.message && (
          <p
            role="alert"
            className="font-mono text-xs uppercase tracking-[0.04em] text-destructive"
          >
            {errors.demoType.message}
          </p>
        )}
      </fieldset>

      {demoType === "onsite" && (
        <NMField
          label="Adresa cabinetului"
          htmlFor="demo-address"
          error={errors.address?.message}
        >
          <NMInput
            id="demo-address"
            placeholder="ex.: Str. Exemplu 10, Sector 2"
            {...register("address")}
          />
        </NMField>
      )}

      {demoType !== "link" && (
        <NMField
          label={`Zile preferate pentru demonstrație (până la ${MAX_DATES})`}
          htmlFor="demo-dates"
          error={errors.preferredDates?.message}
        >
          <Controller
            control={control}
            name="preferredDates"
            render={({ field, fieldState }) => (
              <DemoDatePicker
                id="demo-dates"
                value={field.value}
                onChange={field.onChange}
                aria-invalid={fieldState.invalid || undefined}
              />
            )}
          />
        </NMField>
      )}

      {demoType === "online" && (
        <Controller
          control={control}
          name="preferredSlots"
          render={({ field, fieldState }) => (
            <fieldset className="grid gap-2">
              <legend className="mb-2">
                <NMLabel>Ore preferate (cel puțin un interval)</NMLabel>
              </legend>
              <div className="flex flex-wrap gap-2">
                {DEMO_SLOTS.map((slot) => {
                  const checked = field.value.includes(slot);
                  return (
                    <label
                      key={slot}
                      className={cn(
                        "flex cursor-pointer items-center gap-2 border bg-card px-3 py-2 font-mono text-xs tracking-[0.04em] transition-colors duration-150 hover:border-primary",
                        "has-focus-visible:outline has-focus-visible:outline-1 has-focus-visible:outline-ring",
                        checked
                          ? "border-primary text-foreground"
                          : fieldState.invalid
                            ? "border-destructive text-muted-foreground"
                            : "border-border text-muted-foreground",
                      )}
                    >
                      <input
                        type="checkbox"
                        className="accent-primary"
                        checked={checked}
                        onBlur={field.onBlur}
                        onChange={(e) =>
                          field.onChange(
                            e.target.checked
                              ? DEMO_SLOTS.filter((s) => s === slot || field.value.includes(s))
                              : field.value.filter((s) => s !== slot),
                          )
                        }
                      />
                      {SLOT_LABEL[slot]}
                    </label>
                  );
                })}
              </div>
              {fieldState.error?.message && (
                <p
                  role="alert"
                  className="font-mono text-xs uppercase tracking-[0.04em] text-destructive"
                >
                  {fieldState.error.message}
                </p>
              )}
            </fieldset>
          )}
        />
      )}

      <NMField
        label="Ce v-ar interesa să vedeți? (opțional)"
        htmlFor="demo-message"
        error={errors.message?.message}
      >
        <NMTextarea id="demo-message" rows={3} {...register("message")} />
      </NMField>

      {/* Honeypot — invisible to humans, irresistible to bots. */}
      <div aria-hidden className="absolute left-[-9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="demo-website">Website</label>
        <input
          id="demo-website"
          tabIndex={-1}
          autoComplete="off"
          {...register("website")}
        />
      </div>

      {serverError && <p className="text-sm text-warning">{serverError}</p>}
      <div>
        <NMButton type="submit" disabled={state === "busy"}>
          {state === "busy" ? "Se trimite…" : "Trimite cererea"}
        </NMButton>
      </div>
    </form>
  );
}

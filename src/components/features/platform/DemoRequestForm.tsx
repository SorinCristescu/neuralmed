"use client";

import * as React from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import { requestDemo } from "@/features/platform/server/demoActions";
import {
  CITIES,
  formatDatesRo,
  isValidRoPhone,
} from "@/features/platform/demoSchema";
import { NMButton } from "@/components/nm/button";
import { NMCombobox } from "@/components/nm/combobox";
import { NMField, NMInput, NMTextarea } from "@/components/nm/input";
import { NMPhoneInput } from "@/components/nm/phone-input";
import {
  DemoDatePicker,
  MAX_DATES,
} from "@/components/features/platform/DemoDatePicker";

// Public demo-request form (TASK-116). Validation is RHF + zod (shared rules
// in demoSchema — the server re-validates the same). The `website` field is a
// honeypot: visually hidden, ignored by humans, filled by bots.

const schema = z.object({
  practiceName: z.string().trim().min(2, "Introduceți numele cabinetului.").max(255),
  contactName: z.string().trim().min(2, "Introduceți persoana de contact.").max(160),
  email: z.email("Adresă de email invalidă.").max(255),
  phone: z
    .string()
    .refine(isValidRoPhone, "Număr de telefon invalid (ex.: 0722 123 456)."),
  address: z.string().trim().min(3, "Introduceți adresa cabinetului.").max(300),
  city: z.enum(CITIES),
  preferredDates: z
    .array(z.string())
    .min(1, "Alegeți cel puțin o zi.")
    .max(MAX_DATES),
  message: z.string().max(2000).optional(),
  website: z.string().max(0).optional(),
});

type Values = z.infer<typeof schema>;

export function DemoRequestForm() {
  const [state, setState] = React.useState<"open" | "busy" | "done" | "error">(
    "open",
  );
  const [serverError, setServerError] = React.useState("");

  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    mode: "onBlur",
    defaultValues: {
      practiceName: "",
      contactName: "",
      email: "",
      phone: "",
      address: "",
      city: "București",
      preferredDates: [],
      message: "",
      website: "",
    },
  });

  if (state === "done") {
    return (
      <div className="border border-border-muted bg-card p-6">
        <p className="text-sm text-foreground">
          Cererea a fost trimisă. Vă contactăm pe email pentru confirmarea
          orei — de regulă în aceeași zi lucrătoare.
        </p>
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
      address: v.address,
      city: v.city,
      preferredWindow: formatDatesRo(v.preferredDates),
      message: v.message || undefined,
      website: v.website || undefined,
    });
    if (!result.ok) {
      setServerError(result.message);
      setState("error");
      return;
    }
    setState("done");
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-4">
      <NMField
        label="Numele cabinetului / clinicii"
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

      <NMField
        label="Adresa cabinetului"
        htmlFor="demo-address"
        error={errors.address?.message}
      >
        <NMInput
          id="demo-address"
          placeholder="ex.: Str. Exemplu 10"
          {...register("address")}
        />
      </NMField>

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

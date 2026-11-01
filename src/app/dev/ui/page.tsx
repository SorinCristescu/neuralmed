"use client";

import { Trash2 } from "lucide-react";
import { notFound } from "next/navigation";
import { toast } from "sonner";

import { NMButton } from "@/components/nm/button";
import { NMTabs, NMTabsList, NMTabsTrigger } from "@/components/nm/tabs";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

const specialties = [
  "Cardiologie",
  "Diabet și boli de nutriție",
  "Endocrinologie",
  "Medicină internă",
];

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-medium text-muted-foreground">{title}</h2>
      <div className="flex flex-wrap items-start gap-3">{children}</div>
    </section>
  );
}

// Development-only gallery of the installed UI primitives (TASK-002).
export default function UiGalleryPage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  return (
    <main className="mx-auto w-full max-w-3xl space-y-8 p-8">
      <h1 className="text-2xl font-semibold tracking-tight">UI primitives</h1>

      <Section title="Button">
        <Button>Primary</Button>
        <Button variant="secondary">Secondary</Button>
        <Button variant="outline">Outline</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="destructive">Destructive</Button>
      </Section>

      <Section title="Badge">
        <Badge>Default</Badge>
        <Badge variant="secondary">Secondary</Badge>
        <Badge variant="outline">Outline</Badge>
        <Badge variant="destructive">Destructive</Badge>
      </Section>

      <Section title="Input">
        <Input className="max-w-xs" placeholder="Nume pacient" />
      </Section>

      <Section title="Select">
        <Select>
          <SelectTrigger className="w-56">
            <SelectValue placeholder="Tip de vizită" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="consult">Consult inițial</SelectItem>
            <SelectItem value="control">Control</SelectItem>
            <SelectItem value="ekg">EKG</SelectItem>
          </SelectContent>
        </Select>
      </Section>

      <Section title="Combobox">
        <Combobox items={specialties}>
          <ComboboxInput
            className="w-56"
            placeholder="Caută specialitate"
            showClear
          />
          <ComboboxContent>
            <ComboboxEmpty>Nicio specialitate găsită.</ComboboxEmpty>
            <ComboboxList>
              {(item: string) => (
                <ComboboxItem key={item} value={item}>
                  {item}
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      </Section>

      <Section title="Dialog">
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="outline">Deschide dialog</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Confirmare</DialogTitle>
              <DialogDescription>
                Nimic clinic nu se salvează fără o confirmare explicită.
              </DialogDescription>
            </DialogHeader>
          </DialogContent>
        </Dialog>
      </Section>

      <Section title="Toast (sonner)">
        <Button
          variant="outline"
          onClick={() => toast.success("Notă confirmată.")}
        >
          Arată toast
        </Button>
      </Section>

      <Section title="Tabs">
        <Tabs defaultValue="astazi" className="w-full max-w-md">
          <TabsList>
            <TabsTrigger value="astazi">Astăzi</TabsTrigger>
            <TabsTrigger value="saptamana">Săptămâna</TabsTrigger>
          </TabsList>
          <TabsContent value="astazi" className="text-sm text-muted-foreground">
            Programările de astăzi.
          </TabsContent>
          <TabsContent
            value="saptamana"
            className="text-sm text-muted-foreground"
          >
            Programările săptămânii.
          </TabsContent>
        </Tabs>
      </Section>

      <Section title="Table">
        <Table className="max-w-md">
          <TableHeader>
            <TableRow>
              <TableHead>Ora</TableHead>
              <TableHead>Pacient</TableHead>
              <TableHead>Tip</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>09:00</TableCell>
              <TableCell>A. Popescu</TableCell>
              <TableCell>Consult</TableCell>
            </TableRow>
            <TableRow>
              <TableCell>09:30</TableCell>
              <TableCell>M. Ionescu</TableCell>
              <TableCell>Control</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </Section>

      <Section title="Card">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>Pacient</CardTitle>
            <CardDescription>Fișă demonstrativă</CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Conținut de exemplu pentru primitiva Card.
          </CardContent>
        </Card>
      </Section>

      {/* The shells mount one provider; this gallery sits outside them. */}
      <TooltipProvider delayDuration={300}>
        <Section title="Sfaturi contextuale — cele patru laturi, deschise">
          <div className="grid w-full grid-cols-2 gap-x-4 gap-y-20 py-12">
            {(["top", "right", "bottom", "left"] as const).map((side) => (
              <div key={side} className="flex justify-center">
                <Tooltip open>
                  <TooltipTrigger asChild>
                    <NMButton variant="ghost" size="sm">
                      {side}
                    </NMButton>
                  </TooltipTrigger>
                  <TooltipContent side={side}>Sfat pe latura {side}</TooltipContent>
                </Tooltip>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Sfaturi contextuale — la hover și focus">
          <NMButton hint="Fișa devine definitivă și nu mai poate fi modificată">
            Semnează
          </NMButton>
          <NMButton
            disabled
            hint="Fișa devine definitivă și nu mai poate fi modificată"
            disabledHint="Completați diagnosticul ca să puteți semna"
          >
            Semnează
          </NMButton>
          <NMButton variant="ghost" size="sm" hint="Șterge rândul" hintSide="right">
            <Trash2 aria-hidden />
          </NMButton>
          <NMTabs defaultValue="istoric">
            <NMTabsList>
              <NMTabsTrigger value="istoric" hint="Consultațiile anterioare ale pacientului">
                Istoric
              </NMTabsTrigger>
              <NMTabsTrigger value="documente" hint="Rețete, trimiteri și scrisori emise">
                Documente
              </NMTabsTrigger>
            </NMTabsList>
          </NMTabs>
        </Section>
      </TooltipProvider>

      <Section title="Skeleton">
        <div className="w-full max-w-sm space-y-2">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-24 w-full" />
        </div>
      </Section>
    </main>
  );
}

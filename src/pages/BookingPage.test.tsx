import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BookingPage from "./BookingPage";

const fullVisibleSlots = [
  "14:00", "14:30", "15:00", "15:30", "16:00",
  "16:30", "17:00", "17:30", "18:00", "18:30",
];

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            order: async () => ({
              data: table === "appointments"
                ? fullVisibleSlots.map((time) => ({ time }))
                : [],
            }),
          }),
          single: async () => ({
            data: {
              value: {
                monday: { open: "08:00", close: "19:00", enabled: true },
                tuesday: { open: "08:00", close: "19:00", enabled: true },
                wednesday: { open: "08:00", close: "19:00", enabled: true },
                thursday: { open: "08:00", close: "19:00", enabled: true },
                friday: { open: "08:00", close: "19:00", enabled: true },
                saturday: { open: "08:00", close: "18:00", enabled: true },
                sunday: { open: "00:00", close: "00:00", enabled: false },
              },
            },
          }),
        }),
      }),
      insert: vi.fn(),
    }),
    channel: () => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnThis(),
    }),
    removeChannel: vi.fn(),
    functions: { invoke: vi.fn() },
  },
}));

vi.mock("@/lib/onesignal", () => ({ tagOneSignalUser: vi.fn() }));

const { listReservedTimes } = vi.hoisted(() => ({ listReservedTimes: vi.fn() }));
vi.mock("@/lib/appointments-api", () => ({
  appointmentsApi: { listReservedTimes },
}));

describe("BookingPage agenda cheia", () => {
  beforeEach(() => {
    vi.setSystemTime(new Date("2026-11-27T13:00:00"));
    listReservedTimes.mockReset().mockResolvedValue({ times: [] });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("desabilita a seleção de horários e exibe a mensagem de Agenda Completa", async () => {
    vi.setSystemTime(new Date("2026-05-01T13:00:00"));
    listReservedTimes.mockResolvedValue({ times: fullVisibleSlots });

    const { findByText, getByText, queryByText } = render(
      <MemoryRouter initialEntries={["/agendar?servico=Corte&barbeiro=OneTwo"]}>
        <BookingPage />
      </MemoryRouter>
    );

    expect(await findByText("Agenda Completa")).toBeInTheDocument();
    expect(
      getByText(/Todos os horários para este período já estão reservados/i)
    ).toBeInTheDocument();

    expect(queryByText("14:00")).not.toBeInTheDocument();
    expect(queryByText(/Confirmar via WhatsApp/i)).not.toBeInTheDocument();
  });

  it("permite selecionar e agendar em 31/12/2026 além do limite anterior de 14 dias", async () => {
    const { getByRole, getByText } = render(
      <MemoryRouter initialEntries={["/agendar?servico=Corte&barbeiro=OneTwo"]}>
        <BookingPage />
      </MemoryRouter>
    );

    fireEvent.click(getByRole("button", { name: "Qui 31" }));
    await waitFor(() => expect(listReservedTimes).toHaveBeenCalledWith("2026-12-31", "OneTwo"));
    fireEvent.click(getByRole("button", { name: "08:00" }));
    expect(getByText("Dezembro 2026")).toBeInTheDocument();
    expect(getByRole("button", { name: "Agendar via WhatsApp · 08:00" })).toBeEnabled();
  });

  it("continua ocultando todos os domingos até 31/12/2026", () => {
    const { queryByRole, getAllByRole } = render(
      <MemoryRouter initialEntries={["/agendar?servico=Corte&barbeiro=OneTwo"]}>
        <BookingPage />
      </MemoryRouter>
    );
    expect(queryByRole("button", { name: /^Dom / })).not.toBeInTheDocument();
    expect(getAllByRole("button", { name: /^(Seg|Ter|Qua|Qui|Sex|Sáb) \d{2}$/ })).toHaveLength(30);
  });
});
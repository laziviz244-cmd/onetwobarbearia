import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ClientHomePage from "./ClientHomePage";

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock("react-router-dom", async (importOriginal) => ({
  ...await importOriginal<typeof import("react-router-dom")>(),
  useNavigate: () => navigate,
}));

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  navigate.mockClear();
});

describe("Serviços disponíveis para agendamento", () => {
  it("oferece Corte + Sobrancelha por R$ 35,00 e envia o serviço escolhido ao agendamento", () => {
    const { getByRole } = render(<MemoryRouter><ClientHomePage /></MemoryRouter>);
    fireEvent.click(getByRole("button", { name: "OneTwo OneTwo" }));
    const service = getByRole("button", { name: /Corte \+ Sobrancelha/ });
    expect(within(service).getByText("R$ 35,00")).toBeInTheDocument();
    fireEvent.click(service);
    expect(navigate).toHaveBeenCalledWith("/agendar?servico=Corte%20%2B%20Sobrancelha&barbeiro=OneTwo");
  });

  it("oferece Botox a partir de R$ 50,00 e envia Botox ao agendamento", () => {
    const { getByRole } = render(<MemoryRouter><ClientHomePage /></MemoryRouter>);
    fireEvent.click(getByRole("button", { name: "Black Black" }));
    const service = getByRole("button", { name: /Botox/ });
    expect(within(service).getByText("A partir de R$ 50,00")).toBeInTheDocument();
    fireEvent.click(service);
    expect(navigate).toHaveBeenCalledWith("/agendar?servico=Botox&barbeiro=Black");
  });
});
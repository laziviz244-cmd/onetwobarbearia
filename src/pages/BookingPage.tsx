import { motion, AnimatePresence } from "framer-motion";
import { ArrowLeft, Check, CalendarOff, Loader2 } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useState, useEffect, useMemo, useCallback } from "react";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { getCurrentAppointmentUserId } from "@/lib/appointment-user";
import { appointmentsApi } from "@/lib/appointments-api";
import { tagOneSignalUser } from "@/lib/onesignal";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { addDays, format, startOfDay, getDay } from "date-fns";
import { WhatsAppButton } from "@/components/WhatsAppButton";

const ALL_TIME_SLOTS = [
  "08:00", "08:30", "09:00", "09:30", "10:00", "10:30",
  "11:00", "11:30", "12:00",
  "14:00", "14:30", "15:00", "15:30", "16:00", "16:30",
  "17:00", "17:30", "18:00", "18:30", "19:00", "19:30",
];

const DOW_TO_KEY: Record<number, string> = {
  0: "sunday", 1: "monday", 2: "tuesday", 3: "wednesday",
  4: "thursday", 5: "friday", 6: "saturday",
};

interface DaySchedule {
  open: string;
  close: string;
  enabled: boolean;
}

const DAY_LABELS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MONTH_LABELS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

function generateWeekDays(): { day: string; date: string; full: string; monthLabel: string }[] {
  const today = startOfDay(new Date());
  const endDate = new Date(Math.max(addDays(today, 13).getTime(), new Date(2026, 11, 31).getTime()));
  const days: { day: string; date: string; full: string; monthLabel: string }[] = [];

  for (let i = 0; addDays(today, i) <= endDate; i++) {
    const d = addDays(today, i);
    const dow = getDay(d); // 0=Sun
    if (dow === 0) continue; // skip Sunday
    days.push({
      day: DAY_LABELS[dow],
      date: format(d, "dd"),
      full: format(d, "yyyy-MM-dd"),
      monthLabel: `${MONTH_LABELS[d.getMonth()]} ${d.getFullYear()}`,
    });
  }

  return days;
}

const WHATSAPP_NUMBER = "5577981302545";
const SCHEDULE_FULL_MESSAGE =
  "Agenda Completa! Todos os horários para este período já estão reservados. Por favor, escolha outra data ou entre em contato para mais informações.";

export default function BookingPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const serviceName = searchParams.get("servico");
  const selectedBarber = searchParams.get("barbeiro");

  const weekDays = useMemo(() => generateWeekDays(), []);
  const [selectedDate, setSelectedDate] = useState(() => weekDays[0]?.full ?? "");
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [showNameModal, setShowNameModal] = useState(false);
  const [guestName, setGuestName] = useState("");
  const [isBooking, setIsBooking] = useState(false);
  const [currentDateTime, setCurrentDateTime] = useState(() => new Date());

  const [reservedSlots, setReservedSlots] = useState<string[]>([]);
  const [businessHours, setBusinessHours] = useState<Record<string, DaySchedule> | null>(null);

  const monthLabel = weekDays.find((d) => d.full === selectedDate)?.monthLabel ?? "";

  // Get schedule for selected date
  const selectedDaySchedule = useMemo(() => {
    if (!businessHours || !selectedDate) return null;
    const d = new Date(selectedDate + "T12:00:00");
    const dow = getDay(d);
    const key = DOW_TO_KEY[dow];
    return businessHours[key] ?? null;
  }, [businessHours, selectedDate]);

  const isWalkInWeekday = false;
  const isDayClosed = selectedDaySchedule ? !selectedDaySchedule.enabled : false;

  useEffect(() => {
    let intervalId: number | undefined;

    const syncClock = () => setCurrentDateTime(new Date());
    const now = new Date();
    const msUntilNextMinute = (60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 50;

    const timeoutId = window.setTimeout(() => {
      syncClock();
      intervalId = window.setInterval(syncClock, 60_000);
    }, msUntilNextMinute);

    return () => {
      window.clearTimeout(timeoutId);
      if (intervalId) window.clearInterval(intervalId);
    };
  }, []);

  // Filter time slots based on business hours and hide past slots for today
  const timeSlots = useMemo(() => {
    const baseSlots = !selectedDaySchedule || !selectedDaySchedule.enabled
      ? ALL_TIME_SLOTS
      : ALL_TIME_SLOTS.filter((t) => t >= selectedDaySchedule.open && t < selectedDaySchedule.close);

    if (selectedDate !== format(currentDateTime, "yyyy-MM-dd")) return baseSlots;

    return baseSlots.filter((time) => {
      const [hours, minutes] = time.split(":").map(Number);
      const slotLimit = new Date(selectedDate + "T00:00:00");
      slotLimit.setHours(hours, minutes, 59, 999);
      return currentDateTime <= slotLimit;
    });
  }, [selectedDaySchedule, selectedDate, currentDateTime]);

  const reservedVisibleSlots = timeSlots.filter((time) => reservedSlots.includes(time)).length;
  const isScheduleFull = !isDayClosed && timeSlots.length > 0 && reservedVisibleSlots === timeSlots.length;
  const hasNoBookableSlots = !isDayClosed && timeSlots.length === 0;
  const shouldBlockBooking = isWalkInWeekday || isScheduleFull || hasNoBookableSlots;
  const noSlotsMessage = shouldBlockBooking
    ? SCHEDULE_FULL_MESSAGE
    : null;

  const selectNextWeekend = useCallback(() => {
    const nextFriday = weekDays.find((d) => d.full > selectedDate && getDay(new Date(d.full + "T12:00:00")) === 5);
    if (!nextFriday) return;
    setSelectedDate(nextFriday.full);
    setSelectedTime(null);
  }, [selectedDate, weekDays]);

  // Clear selected time when day closes or the slot is no longer visible
  useEffect(() => {
    if (selectedTime && (isWalkInWeekday || isDayClosed || shouldBlockBooking || !timeSlots.includes(selectedTime) || reservedSlots.includes(selectedTime))) {
      setSelectedTime(null);
    }
  }, [isWalkInWeekday, isDayClosed, shouldBlockBooking, selectedTime, timeSlots, reservedSlots]);

  // Fetch business hours + subscribe to realtime
  useEffect(() => {
    const fetchHours = async () => {
      const { data } = await supabase
        .from("app_settings")
        .select("value")
        .eq("key", "business_hours")
        .single();
      if (data?.value) setBusinessHours(data.value as unknown as Record<string, DaySchedule>);
    };
    fetchHours();

    const channelId = `business-hours-realtime-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const channel = supabase
      .channel(channelId)
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "app_settings",
        filter: "key=eq.business_hours",
      }, (payload) => {
        if (payload.new?.value) {
          setBusinessHours(payload.new.value as unknown as Record<string, DaySchedule>);
        }
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, []);

  useEffect(() => {
    if (!selectedDate) return;
    let cancelled = false;
    const fetchReserved = async () => {
      if (!selectedBarber) return;
      const res = await appointmentsApi.listReservedTimes(selectedDate, selectedBarber);
      if (cancelled) return;
      setReservedSlots(res.times || []);
    };
    setReservedSlots([]);
    fetchReserved();

    // Realtime was removed from this table for security; poll instead so
    // two clients booking the same slot still see updates within ~8s.
    const interval = window.setInterval(fetchReserved, 8000);
    const onFocus = () => fetchReserved();
    window.addEventListener("focus", onFocus);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [selectedDate]);

  const handleConfirm = () => {
    if (!selectedTime || !selectedBarber || isBooking || isWalkInWeekday || shouldBlockBooking || reservedSlots.includes(selectedTime)) return;

    const clientName = getCurrentAppointmentUserId();
    if (!clientName) {
      setShowNameModal(true);
      return;
    }

    finalizeBooking(clientName);
  };

  const handleGuestConfirm = () => {
    if (isBooking) return;
    const name = guestName.trim();
    if (!name) return;
    localStorage.setItem("onetwo_guest_name", name);
    localStorage.setItem("last_logged_user", name);
    setShowNameModal(false);
    void finalizeBooking(name);
  };

  const finalizeBooking = async (clientName: string) => {
    if (!selectedTime || !selectedBarber || isBooking) return;
    setIsBooking(true);

    const d = new Date(selectedDate + "T00:00:00");
    const dateLabel = `${format(d, "dd")}/${format(d, "MM")}`;
    const userId = getCurrentAppointmentUserId() ?? clientName.trim();
    const timeToBook = selectedTime;

    // Atomic reservation via edge function. Unique index blocks duplicates.
    const insRes = await appointmentsApi.create({
      service: serviceName,
      barbeiro: selectedBarber,
      date: selectedDate,
      date_label: dateLabel,
      time: timeToBook,
      status: "Confirmado",
      client_name: clientName,
      user_id: userId,
    });

    if (insRes.error || !insRes.data) {
      console.error("Booking insert failed:", insRes.error);
      setIsBooking(false);

      if (insRes.code === "23505") {
        setSelectedTime(null);
        const refreshed = await appointmentsApi.listReservedTimes(selectedDate, selectedBarber);
        setReservedSlots(refreshed.times || []);
        toast({
          title: "Horário indisponível",
          description: "Este horário acabou de ser preenchido. Por favor, escolha outro.",
          variant: "destructive",
        });
      } else {
        setSelectedTime(null);
        toast({
          title: "Erro ao agendar",
          description: "Não foi possível concluir o agendamento. Tente novamente.",
          variant: "destructive",
        });
      }
      return;
    }

    const inserted = insRes.data;

    // Safety check: Block if professional name is missing
    if (!selectedBarber || selectedBarber === "Geral") {
      console.error("Attempted to send message without professional name", { userId, time: timeToBook });
      setIsBooking(false);
      toast({
        title: "Erro no agendamento",
        description: "Profissional não selecionado corretamente. Por favor, reinicie o processo.",
        variant: "destructive",
      });
      return;
    }

    // Reservation confirmed — only now redirect to WhatsApp.
    const msg = encodeURIComponent(
      `📌 *NOVO AGENDAMENTO*\n\n👤 *Cliente:* ${clientName}\n✂️ *Serviço:* ${serviceName || "Serviço"}\n💈 *Profissional:* ${selectedBarber}\n📅 *Data:* ${dateLabel}\n⏰ *Horário:* ${timeToBook}\n\n✅ *Agendamento realizado pelo App!*`
    );
    const whatsappUrl = `https://api.whatsapp.com/send?phone=${WHATSAPP_NUMBER}&text=${msg}`;

    window.location.href = whatsappUrl;

    setConfirmed(true);

    // 4) Fire-and-forget background tasks
    (async () => {
      tagOneSignalUser(userId);
      try {
        const { data: notifRes } = await supabase.functions.invoke("schedule-notification", {
          body: { clientName: userId, serviceName, barbeiro: selectedBarber, dateLabel, time: timeToBook, date: selectedDate },
        });
        const notifId = (notifRes as any)?.notification_id ?? (notifRes as any)?.id;
        if (notifId && inserted?.id) {
          await appointmentsApi.setNotificationId(inserted.id, notifId);
        }
      } catch (err) {
        console.warn("Notification scheduling failed:", err);
      }
    })();
  };

  if (confirmed) {
    const dateObj = weekDays.find((d) => d.full === selectedDate);
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="flex min-h-[calc(100vh-6rem)] flex-col items-center justify-center bg-background px-6"
      >
        <motion.div
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", stiffness: 300, damping: 20, delay: 0.2 }}
          className="flex h-24 w-24 items-center justify-center rounded-full btn-primary-glow mb-6"
        >
          <Check className="h-12 w-12 text-primary-foreground" strokeWidth={3} />
        </motion.div>
        <h1 className="font-montserrat font-bold text-2xl text-foreground tracking-tighter text-center">
          Agendamento confirmado!
        </h1>
        <p className="text-subtle font-opensans mt-2 text-center">
          {dateObj?.day} {dateObj?.date} · {selectedTime}
        </p>
        <p className="text-dimmed font-opensans text-sm mt-1">Onetwo Barbershop</p>

        <motion.button
          whileTap={{ scale: 0.96 }}
          onClick={() => navigate("/cliente")}
          className="mt-10 w-full max-w-sm rounded-2xl surface-card py-4 font-montserrat font-semibold text-foreground"
        >
          Voltar ao início
        </motion.button>
      </motion.div>
    );
  }

  return (
    <div className="bg-background pb-8">
      {/* Header */}
      <div className="px-6 pt-12 flex items-center gap-4">
        <button
          onClick={() => navigate(-1)}
          className="flex h-10 w-10 items-center justify-center rounded-full surface-card"
        >
          <ArrowLeft className="h-5 w-5 text-foreground" />
        </button>
        <div>
          <h1 className="font-montserrat font-bold text-xl text-foreground tracking-tighter">
            Agendamento
          </h1>
          <p className="text-sm text-dimmed font-opensans">{serviceName || "Serviço"} • {selectedBarber || "Selecione o profissional"}</p>
        </div>
      </div>

      {/* Date selector */}
      <div className="px-6 mt-6">
        <h2 className="font-montserrat font-bold text-foreground tracking-tighter mb-3">
          {monthLabel}
        </h2>
        <div className="flex gap-2 overflow-x-auto pb-2">
          {weekDays.map((d) => (
            <motion.button
              key={d.full}
              whileTap={{ scale: 0.95 }}
              onClick={() => {
                setSelectedDate(d.full);
                setSelectedTime(null);
              }}
              className={`flex flex-col items-center gap-1 rounded-2xl px-4 py-3 min-w-[60px] transition-colors ${
                selectedDate === d.full ? "btn-primary-glow" : "surface-card"
              }`}
            >
              <span
                className={`text-xs font-opensans ${
                  selectedDate === d.full ? "text-primary-foreground" : "text-dimmed"
                }`}
              >
                {d.day}
              </span>
              <span
                className={`font-montserrat font-bold text-lg tabular-nums ${
                  selectedDate === d.full ? "text-primary-foreground" : "text-foreground"
                }`}
              >
                {d.date}
              </span>
            </motion.button>
          ))}
        </div>
      </div>

      {/* Time slots */}
      <div className="px-6 mt-8">
        <AnimatePresence mode="wait">
          {isDayClosed ? (
            <motion.div
              key="closed"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.3 }}
              className="flex flex-col items-center justify-center py-16 rounded-2xl surface-card gap-3"
            >
              <CalendarOff className="h-10 w-10 text-dimmed" />
              <p className="font-montserrat font-bold text-foreground text-lg">Fechado para agendamentos</p>
              <p className="text-dimmed font-opensans text-sm text-center px-4">
                Este dia não está disponível. Selecione outra data.
              </p>
            </motion.div>
          ) : (
            <motion.div
              key="open"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.3 }}
            >
              <h2 className="font-montserrat font-bold text-foreground tracking-tighter mb-3">
                Horários disponíveis
              </h2>
              {noSlotsMessage ? (
                <motion.div
                  key="schedule-full"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex flex-col items-center justify-center gap-3 rounded-2xl surface-card px-5 py-10 text-center"
                >
                  <CalendarOff className="h-10 w-10 text-primary" />
                  <p className="font-montserrat text-lg font-bold text-foreground">Agenda Completa</p>
                  <p className="font-opensans text-sm leading-relaxed text-dimmed">{noSlotsMessage}</p>
                </motion.div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {timeSlots.map((time) => {
                    const isReserved = reservedSlots.includes(time);
                    return (
                      <motion.button
                        key={time}
                        whileTap={isReserved || !selectedBarber ? undefined : { scale: 0.95 }}
                        onClick={() => {
                          if (!selectedBarber) {
                            toast({
                              title: "Escolha um profissional",
                              description: "Selecione o profissional no topo da tela antes de escolher um horário.",
                            });
                            return;
                          }
                          if (isReserved) {
                            toast({
                              title: "Putz! Horário indisponível",
                              description: "Este horário já foi reservado por outro cliente. Por favor, marque outro.",
                              variant: "destructive",
                            });
                            return;
                          }
                          setSelectedTime(time);
                        }}
                        disabled={isReserved || isBooking || !selectedBarber}
                        className={`rounded-xl px-2 py-3 font-opensans text-sm tabular-nums transition-colors ${
                          isReserved
                            ? "surface-card opacity-40 cursor-not-allowed"
                            : selectedTime === time && selectedBarber
                              ? "btn-primary-glow text-primary-foreground font-semibold"
                              : "surface-card text-foreground font-semibold"
                        } ${!selectedBarber ? "opacity-30 cursor-not-allowed" : ""}`}
                      >
                        {isReserved ? (
                          <span className="flex flex-col items-center leading-tight text-muted-foreground">
                            <span>{time}</span>
                            <span className="text-[10px]">Reservado</span>
                          </span>
                        ) : (
                          time
                        )}
                      </motion.button>
                    );
                  })}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Confirm Button - Appears only when time is selected */}
      {selectedTime && selectedBarber && !shouldBlockBooking && !reservedSlots.includes(selectedTime) && (
        <div className="fixed bottom-20 left-0 right-0 p-6 bg-gradient-to-t from-black/95 via-black/80 to-transparent z-50">
          <motion.button
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            whileTap={{ scale: 0.96 }}
            transition={{ type: "spring", stiffness: 400, damping: 25 }}
            onClick={() => handleConfirm()}
            disabled={isBooking}
            className="flex w-full items-center justify-center gap-2 rounded-2xl py-4 font-montserrat font-bold text-base tracking-tight shadow-[0_8px_30px_rgb(37,211,102,0.4)] transition-all border-2 border-white/10 disabled:opacity-80"
            style={{ 
              background: "#25D366", 
              color: "#FFFFFF"
            }}
          >
            {isBooking ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Validando horário...
              </>
            ) : (
              <>Agendar via WhatsApp · {selectedTime}</>
            )}
          </motion.button>
        </div>
      )}

      {/* Guest Name Modal */}
      <Dialog open={showNameModal} onOpenChange={setShowNameModal}>
        <DialogContent
          className="rounded-2xl border-0 max-w-[340px]"
          style={{
            background: "hsl(0 0% 5%)",
            border: "1px solid hsl(43 70% 45% / 0.4)",
          }}
        >
          <DialogHeader>
            <DialogTitle className="font-montserrat font-bold text-foreground text-center">
              Qual o seu nome?
            </DialogTitle>
            <DialogDescription className="text-center text-dimmed font-opensans text-sm">
              Para registrar seu agendamento
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4 mt-2">
            <Input
              placeholder="Seu nome"
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleGuestConfirm()}
              className="rounded-xl border-0 font-opensans"
              style={{
                background: "hsl(0 0% 10%)",
                color: "hsl(0 0% 100%)",
              }}
              autoFocus
            />
            <motion.button
              whileTap={{ scale: 0.96 }}
              onClick={handleGuestConfirm}
              disabled={!guestName.trim() || isBooking}
              className="flex w-full items-center justify-center gap-2 rounded-2xl py-3 font-montserrat font-bold text-sm tracking-tight disabled:opacity-40"
              style={{ background: "#25D366", color: "#FFFFFF" }}
            >
              {isBooking ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Validando...
                </>
              ) : (
                <>Confirmar Agendamento</>
              )}
            </motion.button>
          </div>
        </DialogContent>
      </Dialog>
      {/* WhatsApp Button for queries - Appears only when schedule is full */}
      {isScheduleFull && (
        <div className="mt-8 mb-24 px-6">
          <WhatsAppButton isScheduleFull={isScheduleFull} />
        </div>
      )}
    </div>
  );
}

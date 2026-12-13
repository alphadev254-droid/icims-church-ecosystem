import { useState, useRef, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useNavigate } from 'react-router-dom';
import { jsPDF } from 'jspdf';
import imageCompression from 'browser-image-compression';
import { eventsService, type ChurchEvent } from '@/services/events';
import { TicketCategoryEditor } from '@/components/events/TicketCategoryEditor';
import { EventCertificateDialog } from '@/components/events/EventCertificateDialog';
import { OwnEventCertificate } from '@/components/events/CertificateDownloadButton';
import { TicketCategoryPicker } from '@/components/events/TicketCategoryPicker';
import { ticketCategoriesInput } from '@/lib/ticket-categories';
import { ResourceBookingDialog, type BookingActivity } from '@/components/resource-booking/ResourceBookingDialog';
import { ProgramDialog } from '@/components/programs/ProgramDialog';
import { paymentService } from '@/services/payments';
import { useRole } from '@/hooks/useRole';
import { useHasFeature, useCheckLimit } from '@/hooks/usePackageFeatures';
import apiClient from '@/lib/api-client';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ChurchSelect } from '@/components/ChurchSelect';
import {
  Plus, Calendar, MapPin, Clock, Pencil, Trash2, Ticket,
  Upload, X, Eye, Wallet, Lock, Copy, Check, MoreHorizontal,
  Share2, QrCode, Download, ImageIcon, FileText, ChevronDown,
  CalendarClock, ClipboardList,
} from 'lucide-react';
import { ExportImportButtons } from '@/components/ExportImportButtons';
import { toast } from 'sonner';
import { useAuthStore } from '@/stores/authStore';
import { Link } from 'react-router-dom';
import { buildPublicEventUrl } from '@/lib/public-links';
import { PACKAGE_FEATURES } from '@/lib/package-features';
import { decimalInputProps, digitsInputProps, sanitizeDecimalInput, sanitizeDigitsInput } from '@/lib/numeric-input';
import { scheduleInputInTimeZone, scheduleTimeInTimeZone } from '@/components/scheduling/ExactDateSchedulePicker';
import { OccurrenceRangePicker, type ScheduleOccurrenceRange } from '@/components/scheduling/OccurrenceRangePicker';

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------
function inclusiveEventDays(startDate: string, endDate: string) {
  const start = new Date(`${startDate}T00:00:00.000Z`);
  const end = new Date(`${endDate}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 1;
  return Math.max(1, Math.floor((end.getTime() - start.getTime()) / 86_400_000) + 1);
}

function recurrenceSupportsDuration(frequency: 'daily' | 'weekly' | 'monthly' | 'yearly', interval: number, durationDays: number) {
  const cadenceDays = frequency === 'daily' ? interval
    : frequency === 'weekly' ? interval * 7
      : frequency === 'monthly' ? interval * 28
        : interval * 365;
  return durationDays <= cadenceDays;
}

const schema = z.object({
  title: z.string().trim().min(1, 'Title required').max(191),
  description: z.string().trim().max(20_000).optional().default(''),
  date: z.string().min(1, 'Date required'),
  endDate: z.string().min(1, 'End date required'),
  time: z.string().min(1, 'Time required'),
  endTime: z.string().min(1, 'End time required'),
  location: z.string().trim().min(1, 'Location required').max(191),
  type: z.enum(['service', 'meeting', 'conference', 'outreach', 'fellowship']),
  status: z.enum(['upcoming', 'ongoing', 'completed', 'cancelled']).default('upcoming'),
  churchId: z.string().trim().default(''),
  contactEmail: z.string().trim().max(191).email('Valid email required').optional().or(z.literal('')),
  contactPhone: z.string().optional(),
  requiresTicket: z.boolean().default(false),
  isFree: z.boolean().default(true),
  ticketPrice: z.number().nullable().optional(),
  ticketCategories: ticketCategoriesInput.optional(),
  replaceOverallTicketCap: z.literal(true).optional(),
  currency: z.enum(['MWK', 'KES']).optional(),
  totalTickets: z.preprocess(
    (val) =>
      val === '' || val === null || val === undefined || (typeof val === 'number' && isNaN(val as number))
        ? undefined
        : val,
    z.number().int().min(1).max(1_000_000).optional(),
  ),
  ticketSalesCutoff: z.string().optional(),
  allowPublicTicketing: z.boolean().default(false),
  imageUrl: z.string().nullable().optional(),
  scopeType: z.enum(['one_church', 'selected_churches', 'all_churches']).default('one_church'),
  churchIds: z.array(z.string()).default([]),
  deliveryMode: z.enum(['now', 'scheduled']).default('now'),
  schedulePattern: z.enum(['repeat', 'custom_dates']).default('repeat'),
  occurrenceDates: z.array(z.string()).default([]),
  occurrenceRanges: z.array(z.object({
    startDate: z.string().min(1),
    endDate: z.string().min(1),
    startTime: z.string().min(1),
    endTime: z.string().min(1),
  })).default([]),
  recurrenceRule: z.object({
    frequency: z.enum(['none', 'daily', 'weekly', 'monthly', 'yearly']).default('none'),
    interval: z.number().int().positive().default(1),
    daysOfWeek: z.array(z.string()).default([]),
    dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
    monthOfYear: z.number().int().min(1).max(12).nullable().optional(),
    startsAt: z.string().optional(),
    endsAt: z.string().nullable().optional(),
    count: z.number().int().positive().nullable().optional(),
  }).nullable().optional(),
}).superRefine((data, ctx) => {
  if (new Date(data.endDate) < new Date(data.date)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['endDate'],
      message: 'End date must be on or after start date',
    });
  }
  if (data.scopeType === 'one_church' && !data.churchId) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['churchId'], message: 'Select a church' });
  }
  if (data.scopeType === 'selected_churches' && data.churchIds.length === 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['churchIds'], message: 'Select at least one church' });
  }
  if (data.deliveryMode === 'scheduled') {
    if (data.schedulePattern === 'custom_dates') {
      const ranges = [...data.occurrenceRanges].sort((left, right) =>
        `${left.startDate}T${left.startTime}`.localeCompare(`${right.startDate}T${right.startTime}`));
      ranges.forEach((range, index) => {
        if (`${range.endDate}T${range.endTime}` <= `${range.startDate}T${range.startTime}`) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['occurrenceRanges', index], message: `Occurrence ${index + 1} must end after it starts` });
        }
        if (index > 0 && `${range.startDate}T${range.startTime}` < `${ranges[index - 1].endDate}T${ranges[index - 1].endTime}`) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['occurrenceRanges', index], message: `Occurrence ${index + 1} overlaps the previous occurrence` });
        }
      });
    }
    const recurrence = data.recurrenceRule;
    if (data.schedulePattern === 'repeat' && recurrence?.frequency === 'weekly' && recurrence.daysOfWeek.length === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['recurrenceRule', 'daysOfWeek'], message: 'Select at least one weekday' });
    }
    if (recurrence?.frequency === 'monthly' && !recurrence.dayOfMonth) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['recurrenceRule', 'dayOfMonth'], message: 'Choose a day of the month' });
    }
    if (recurrence?.frequency === 'monthly' && recurrence.dayOfMonth && recurrence.dayOfMonth > 28) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['recurrenceRule', 'dayOfMonth'], message: 'Monthly schedules must use a day from 1 to 28' });
    }
    if (recurrence?.frequency === 'yearly' && (!recurrence.monthOfYear || !recurrence.dayOfMonth)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['recurrenceRule', 'monthOfYear'], message: 'Choose a month and day' });
    }
    if (recurrence?.endsAt && recurrence.endsAt < data.date) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['recurrenceRule', 'endsAt'], message: 'Repeat end date must be on or after the event start date' });
    }
    if (data.schedulePattern === 'repeat' && recurrence?.frequency && recurrence.frequency !== 'none') {
      const durationDays = inclusiveEventDays(data.date, data.endDate);
      if (!recurrenceSupportsDuration(recurrence.frequency, recurrence.interval, durationDays)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['recurrenceRule', 'frequency'],
          message: `This ${durationDays}-day event overlaps with that repeat interval`,
        });
      }
    }
  }
});

type FormValues = z.infer<typeof schema>;

const WEEK_DAYS = [
  { value: 'sunday', label: 'Su' },
  { value: 'monday', label: 'Mo' },
  { value: 'tuesday', label: 'Tu' },
  { value: 'wednesday', label: 'We' },
  { value: 'thursday', label: 'Th' },
  { value: 'friday', label: 'Fr' },
  { value: 'saturday', label: 'Sa' },
];

function defaultRecurrenceRule(): NonNullable<FormValues['recurrenceRule']> {
  return {
    frequency: 'none',
    interval: 1,
    daysOfWeek: [],
    dayOfMonth: null,
    monthOfYear: null,
    startsAt: '',
    endsAt: null,
    count: null,
  };
}

function localDateInputValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function safeFileName(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'event';
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const getImageUrl = (path?: string): string => {
  if (!path) return '';
  if (path.startsWith('data:') || path.startsWith('http')) return path;
  const base = (import.meta.env.VITE_STATIC_URL || 'http://localhost:5000').replace(/['"]|\/$|^\/api$/g, '');
  return `${base}${path}`;
};

const statusVariant = (s: string): 'default' | 'secondary' | 'destructive' | 'outline' => {
  if (s === 'upcoming') return 'default';
  if (s === 'completed') return 'secondary';
  if (s === 'cancelled') return 'destructive';
  return 'outline';
};

const eventAvailabilityLabel = (event: ChurchEvent): string => {
  if (event.scopeType === 'all_churches') return 'All churches';
  const names = event.availableChurches?.map(church => church.name).filter(Boolean) ?? [];
  if (names.length > 1) return `${names.length} churches`;
  return names[0] || event.churchName || 'Church';
};

// ---------------------------------------------------------------------------
// EventForm
// ---------------------------------------------------------------------------
interface EventFormProps {
  defaultValues?: Partial<FormValues>;
  onSubmit: (v: FormValues) => void;
  isPending: boolean;
  submitLabel: string;
  churches?: Array<{ id: string; name: string }>;
  canUseTicketing?: boolean;
  canUsePublicLinks?: boolean;
  canUseGuestBooking?: boolean;
  canUseOnlinePayments?: boolean;
  canCreateSchedule?: boolean;
  canUseRecurringSchedules?: boolean;
  canDeleteSchedule?: boolean;
  isDraftOccurrence?: boolean;
  allowEmptySchedule?: boolean;
}

function EventForm({
  defaultValues,
  onSubmit,
  isPending,
  submitLabel,
  churches = [],
  canUseTicketing = true,
  canUsePublicLinks = true,
  canUseGuestBooking = true,
  canUseOnlinePayments = true,
  canCreateSchedule = false,
  canUseRecurringSchedules = false,
  canDeleteSchedule = true,
  isDraftOccurrence = false,
  allowEmptySchedule = false,
}: EventFormProps) {
  const [isUploading, setIsUploading] = useState(false);
  const imageFileRef = useRef<File | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      type: 'service',
      status: 'upcoming',
      description: '',
      requiresTicket: false,
      isFree: true,
      allowPublicTicketing: false,
      currency: 'MWK',
      scopeType: 'one_church',
      churchIds: [],
      deliveryMode: 'now',
      schedulePattern: 'repeat',
      occurrenceDates: [],
      occurrenceRanges: [],
      endTime: '10:00',
      recurrenceRule: defaultRecurrenceRule(),
      ...defaultValues,
    },
  });

  // Ensure controlled fields are synced when defaultValues arrive (critical for edit mode)
  useEffect(() => {
    if (defaultValues?.churchId) setValue('churchId', defaultValues.churchId);
    if (defaultValues?.type) setValue('type', defaultValues.type);
    if (defaultValues?.status) setValue('status', defaultValues.status);
    if (defaultValues?.currency) setValue('currency', defaultValues.currency);
    if (defaultValues?.scopeType) setValue('scopeType', defaultValues.scopeType);
    if (defaultValues?.churchIds) setValue('churchIds', defaultValues.churchIds);
    if (defaultValues?.deliveryMode) setValue('deliveryMode', defaultValues.deliveryMode);
    if (defaultValues?.schedulePattern) setValue('schedulePattern', defaultValues.schedulePattern);
    if (defaultValues?.occurrenceDates) setValue('occurrenceDates', defaultValues.occurrenceDates);
    if (defaultValues?.occurrenceRanges) setValue('occurrenceRanges', defaultValues.occurrenceRanges);
    if (defaultValues?.requiresTicket !== undefined) setValue('requiresTicket', defaultValues.requiresTicket);
    if (defaultValues?.isFree !== undefined) setValue('isFree', defaultValues.isFree);
    if (defaultValues?.allowPublicTicketing !== undefined) setValue('allowPublicTicketing', defaultValues.allowPublicTicketing);
    if (defaultValues?.imageUrl) setValue('imageUrl', defaultValues.imageUrl);
    if (defaultValues?.recurrenceRule) setValue('recurrenceRule', defaultValues.recurrenceRule);
  }, []); // run once on mount — defaultValues won't change between mounts

  const churchId = watch('churchId');
  const scopeType = watch('scopeType');
  const selectedChurchIds = watch('churchIds') || [];
  const requiresTicket = watch('requiresTicket');
  const marketChurchId = scopeType === 'all_churches' ? undefined : scopeType === 'selected_churches' ? selectedChurchIds[0] || churchId : churchId;
  const market = useQuery({
    queryKey: ['event-ticket-currency', marketChurchId],
    queryFn: () => eventsService.getTicketCurrency(marketChurchId),
    enabled: Boolean(requiresTicket && (marketChurchId || scopeType === 'all_churches')),
    retry: false,
  });
  const ticketCurrency = market.data?.currency;
  const isFree = watch('isFree');
  const imageUrl = watch('imageUrl');
  const deliveryMode = watch('deliveryMode') || 'now';
  const schedulePattern = watch('schedulePattern') || 'repeat';
  const occurrenceRanges = watch('occurrenceRanges') || [];
  const recurrenceRule = watch('recurrenceRule') ?? defaultRecurrenceRule();
  const recurrenceFrequency = recurrenceRule.frequency ?? 'none';
  const recurrenceDays = recurrenceRule.daysOfWeek ?? [];
  const recurrenceEndsAt = recurrenceRule.endsAt ?? '';
  const eventStartDate = watch('date') || '';
  const eventEndDate = watch('endDate') || '';
  const todayInput = localDateInputValue();
  const earliestScheduledDate = eventStartDate && eventStartDate > todayInput ? eventStartDate : todayInput;
  const eventDurationDays = inclusiveEventDays(eventStartDate, eventEndDate);
  const recurrenceInterval = Math.max(1, recurrenceRule.interval ?? 1);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Immediate preview
    const reader = new FileReader();
    reader.onloadend = () => setValue('imageUrl', reader.result as string);
    reader.readAsDataURL(file);

    // Compress in background
    try {
      const compressed = await imageCompression(file, {
        maxSizeMB: 1,
        maxWidthOrHeight: 1200,
        useWebWorker: true,
      });
      imageFileRef.current = compressed;
    } catch {
      imageFileRef.current = file;
    }
  };

  const handleFormSubmit = async (values: FormValues) => {
    if (values.requiresTicket && !ticketCurrency) {
      toast.error('Select a church and confirm the ministry currency before saving.');
      return;
    }
    delete values.currency;
    if (values.ticketCategories?.length) {
      if (defaultValues?.totalTickets && !values.replaceOverallTicketCap) {
        toast.error('Confirm that the categories should replace the overall ticket limit.');
        return;
      }
      delete values.totalTickets;
      const active = values.ticketCategories.filter(category => !category.archived);
      if (active.length) {
        values.isFree = active.every(category => category.priceMinor === 0);
        values.ticketPrice = Math.min(...active.map(category => category.priceMinor)) / 100;
      }
    }
    if (values.deliveryMode === 'scheduled'
      && values.schedulePattern === 'custom_dates'
      && values.occurrenceRanges.length === 0
      && !allowEmptySchedule) {
      toast.error('Add at least one event occurrence');
      return;
    }
    // Upload new image if one was selected
    if (imageFileRef.current) {
      setIsUploading(true);
      const formData = new FormData();
      formData.append('image', imageFileRef.current, imageFileRef.current.name);
      try {
        const { data } = await apiClient.post('/upload/image', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        values.imageUrl = data.url;
      } catch (err) {
        toast.error('Failed to upload image');
        return;
      } finally {
        setIsUploading(false);
      }
    } else if (values.imageUrl?.startsWith('data:')) {
      values.imageUrl = '';
    }
    onSubmit({
      ...values,
      occurrenceDates: [],
      occurrenceRanges: values.deliveryMode === 'scheduled' && values.schedulePattern === 'custom_dates'
        ? values.occurrenceRanges
        : [],
      recurrenceRule: values.deliveryMode === 'scheduled' && values.schedulePattern === 'repeat'
        ? { ...defaultRecurrenceRule(), ...values.recurrenceRule }
        : null,
    });
  };

  const busy = isPending || isUploading;
  const categoryList = watch('ticketCategories') ?? [];
  const activeCategories = categoryList.filter(category => !category.archived);
  const categoryCapacity = activeCategories.some(category => category.capacity == null)
    ? 'Unlimited'
    : activeCategories.reduce((total, category) => total + (category.capacity ?? 0), 0).toLocaleString();

  return (
    <form
      onSubmit={handleSubmit(handleFormSubmit, (errs) => {
        console.log('[EventForm] Validation errors:', errs);
        const firstError = Object.values(errs)[0];
        toast.error(firstError?.message || 'Please fix validation errors');
      })}
      className="space-y-3"
    >
      {/* Availability */}
      <div className="space-y-2 rounded-md border border-border p-3">
        <div>
          <Label className="text-xs sm:text-sm">Event availability</Label>
          <Select value={scopeType} onValueChange={value => {
            setValue('scopeType', value as FormValues['scopeType'], { shouldValidate: true, shouldDirty: true });
            if (value === 'one_church') setValue('churchIds', [], { shouldValidate: true, shouldDirty: true });
          }}>
            <SelectTrigger className="h-8 text-xs sm:h-10 sm:text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="one_church">One church</SelectItem>
              <SelectItem value="selected_churches">Selected churches</SelectItem>
              <SelectItem value="all_churches">All my accessible churches</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {scopeType === 'one_church' && (
          <div>
            <ChurchSelect value={churchId} onValueChange={(v) => setValue('churchId', v, { shouldValidate: true })} />
            {errors.churchId && <p className="text-xs text-destructive mt-1">{errors.churchId.message}</p>}
          </div>
        )}

        {scopeType === 'selected_churches' && (
          <div className="space-y-2">
            <Label className="text-xs sm:text-sm">Churches</Label>
            <div className="max-h-40 overflow-y-auto rounded-md border border-border divide-y divide-border">
              {churches.map(church => {
                const checked = selectedChurchIds.includes(church.id);
                return (
                  <label key={church.id} className="flex items-center gap-2 px-3 py-2 text-xs sm:text-sm cursor-pointer hover:bg-muted/40">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        const next = checked
                          ? selectedChurchIds.filter(id => id !== church.id)
                          : [...selectedChurchIds, church.id];
                        setValue('churchIds', next, { shouldDirty: true, shouldValidate: true });
                        if (!churchId && next[0]) setValue('churchId', next[0], { shouldDirty: true, shouldValidate: true });
                      }}
                      className="h-4 w-4"
                    />
                    <span className="min-w-0 flex-1 truncate">{church.name}</span>
                  </label>
                );
              })}
              {churches.length === 0 && (
                <div className="px-3 py-3 text-xs text-muted-foreground">No churches available.</div>
              )}
            </div>
            {errors.churchIds && <p className="text-xs text-destructive">{errors.churchIds.message}</p>}
          </div>
        )}

        {scopeType === 'all_churches' && (
          <p className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
            This event will be available to every church you are allowed to manage.
          </p>
        )}
      </div>

      <input type="hidden" {...register('churchId')} />
      <input type="hidden" {...register('scopeType')} />

      {/* Title */}
      <div>
        <Label htmlFor="event-title" className="text-xs sm:text-sm">Name of the Event</Label>
        <Input id="event-title" maxLength={191} {...register('title')} className="h-8 text-xs sm:h-10 sm:text-sm" />
        {errors.title && <p className="text-xs text-destructive mt-1">{errors.title.message}</p>}
      </div>

      {/* Description */}
      <div>
        <Label htmlFor="event-description" className="text-xs sm:text-sm">
          Description <span className="text-muted-foreground text-xs">(optional)</span>
        </Label>
        <Textarea id="event-description" maxLength={20_000} {...register('description')} rows={2} className="text-xs sm:text-sm" />
      </div>

      {deliveryMode === 'scheduled' && schedulePattern === 'custom_dates' && (
        <>
          <input type="hidden" {...register('date')} />
          <input type="hidden" {...register('endDate')} />
          <input type="hidden" {...register('time')} />
          <input type="hidden" {...register('endTime')} />
        </>
      )}

      {!(deliveryMode === 'scheduled' && schedulePattern === 'custom_dates') && (
      <>
      {/* Continuous event range */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="event-start-date" className="text-xs sm:text-sm">Start Date</Label>
          <Input
            id="event-start-date"
            type="date"
            min={deliveryMode === 'scheduled' ? todayInput : undefined}
            {...register('date', {
              onChange: event => {
                const nextStart = event.target.value;
                if (eventEndDate && eventEndDate < nextStart) {
                  setValue('endDate', nextStart, { shouldDirty: true, shouldValidate: true });
                }
                if (recurrenceEndsAt && recurrenceEndsAt < nextStart) {
                  setValue('recurrenceRule', { ...recurrenceRule, endsAt: nextStart, count: null }, { shouldDirty: true });
                }
              },
            })}
            className="h-8 text-xs sm:h-10 sm:text-sm"
          />
          {errors.date && <p className="text-xs text-destructive mt-1">{errors.date.message}</p>}
        </div>
        <div>
          <Label htmlFor="event-end-date" className="text-xs sm:text-sm">End Date</Label>
          <Input id="event-end-date" type="date" min={eventStartDate || undefined} {...register('endDate')} className="h-8 text-xs sm:h-10 sm:text-sm" />
          {errors.endDate && <p className="text-xs text-destructive mt-1">{errors.endDate.message}</p>}
        </div>
      </div>

      {/* Times */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="event-start-time" className="text-xs sm:text-sm">Start Time</Label>
          <Input id="event-start-time" type="time" {...register('time')} className="h-8 text-xs sm:h-10 sm:text-sm" />
          {errors.time && <p className="text-xs text-destructive mt-1">{errors.time.message}</p>}
        </div>
        <div>
          <Label htmlFor="event-end-time" className="text-xs sm:text-sm">End Time</Label>
          <Input id="event-end-time" type="time" {...register('endTime')} className="h-8 text-xs sm:h-10 sm:text-sm" />
          {errors.endTime && <p className="text-xs text-destructive mt-1">{errors.endTime.message}</p>}
        </div>
      </div>
      </>
      )}

      {!isDraftOccurrence && <div className="space-y-3 rounded-md border border-border p-3">
        <div className="flex items-center gap-2">
          <CalendarClock className="h-4 w-4 text-accent" />
          <Label className="text-xs sm:text-sm">Event Mode</Label>
        </div>
        <p className="text-xs text-muted-foreground">
          Choose whether this event is published now or added to the scheduler.
        </p>
        <Select value={deliveryMode} onValueChange={value => {
          setValue('deliveryMode', value as FormValues['deliveryMode'], { shouldDirty: true, shouldValidate: true });
          if (value !== 'scheduled') {
            setValue('recurrenceRule', defaultRecurrenceRule(), { shouldDirty: true });
            setValue('occurrenceDates', [], { shouldDirty: true });
            setValue('occurrenceRanges', [], { shouldDirty: true });
          } else if (!eventStartDate || eventStartDate < todayInput) {
            setValue('date', todayInput, { shouldDirty: true, shouldValidate: true });
            if (!eventEndDate || eventEndDate < todayInput) {
              setValue('endDate', todayInput, { shouldDirty: true, shouldValidate: true });
            }
          }
        }}>
          <SelectTrigger className="h-8 text-xs sm:h-10 sm:text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="now" disabled={deliveryMode === 'scheduled' && !canDeleteSchedule}>Publish now</SelectItem>
            {(canCreateSchedule || deliveryMode === 'scheduled') && <SelectItem value="scheduled">Schedule</SelectItem>}
          </SelectContent>
        </Select>
        {!canCreateSchedule && deliveryMode !== 'scheduled' && (
          <p className="text-xs text-muted-foreground">Scheduling is not enabled for your role or package.</p>
        )}
        {!canCreateSchedule && deliveryMode === 'scheduled' && (
          <p className="text-xs text-destructive">This event has a schedule, but your role or package cannot modify schedules.</p>
        )}
      </div>}

      {!isDraftOccurrence && deliveryMode === 'scheduled' && (
      <div className="space-y-3 rounded-md border border-border p-3">
        <div>
          <Label className="text-xs sm:text-sm">Schedule Type</Label>
          <p className="mb-2 text-xs text-muted-foreground">Use one continuous start/end range with optional recurrence, or add independent event ranges.</p>
          <div className="grid grid-cols-2 overflow-hidden rounded-md border border-border">
            <Button
              type="button"
              variant={schedulePattern === 'repeat' ? 'secondary' : 'ghost'}
              className="h-9 rounded-none"
              onClick={() => {
                setValue('schedulePattern', 'repeat', { shouldDirty: true, shouldValidate: true });
                setValue('occurrenceDates', [], { shouldDirty: true });
                setValue('occurrenceRanges', [], { shouldDirty: true });
              }}
            >
              Continuous event
            </Button>
            <Button
              type="button"
              variant={schedulePattern === 'custom_dates' ? 'secondary' : 'ghost'}
              className="h-9 rounded-none border-l border-border"
              onClick={() => {
                setValue('schedulePattern', 'custom_dates', { shouldDirty: true, shouldValidate: true });
                setValue('recurrenceRule', defaultRecurrenceRule(), { shouldDirty: true });
              }}
              disabled={!canUseRecurringSchedules}
            >
              Selected dates
            </Button>
          </div>
        </div>

        {schedulePattern === 'custom_dates' && (
          <OccurrenceRangePicker
            value={occurrenceRanges as ScheduleOccurrenceRange[]}
            onChange={ranges => {
              setValue('occurrenceRanges', ranges, { shouldDirty: true, shouldValidate: true });
              if (ranges[0]) {
                setValue('date', ranges[0].startDate, { shouldDirty: true, shouldValidate: true });
                setValue('endDate', ranges[0].endDate, { shouldDirty: true, shouldValidate: true });
                setValue('time', ranges[0].startTime, { shouldDirty: true, shouldValidate: true });
                setValue('endTime', ranges[0].endTime, { shouldDirty: true, shouldValidate: true });
              }
            }}
            minimumDate={todayInput}
            defaultStartTime={watch('time') || '09:00'}
            defaultEndTime={watch('endTime') || '10:00'}
          />
        )}
        {errors.occurrenceRanges && <p className="text-xs text-destructive">{errors.occurrenceRanges.message}</p>}

        {schedulePattern === 'repeat' && (
        <>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label className="text-xs sm:text-sm">Repeat</Label>
            <p className="mb-1 text-xs text-muted-foreground">Choose how this event repeats.</p>
            <Select
              value={recurrenceFrequency}
              onValueChange={(frequency) => setValue('recurrenceRule', { ...defaultRecurrenceRule(), ...recurrenceRule, frequency: frequency as any }, { shouldDirty: true })}
              disabled={!canUseRecurringSchedules}
            >
              <SelectTrigger className="h-8 text-xs sm:h-10 sm:text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None</SelectItem>
                {(canUseRecurringSchedules || recurrenceFrequency !== 'none') && (
                  <>
                    <SelectItem value="daily" disabled={!recurrenceSupportsDuration('daily', recurrenceInterval, eventDurationDays)}>Daily</SelectItem>
                    <SelectItem value="weekly" disabled={!recurrenceSupportsDuration('weekly', recurrenceInterval, eventDurationDays)}>Weekly</SelectItem>
                    <SelectItem value="monthly" disabled={!recurrenceSupportsDuration('monthly', recurrenceInterval, eventDurationDays)}>Monthly</SelectItem>
                    <SelectItem value="yearly" disabled={!recurrenceSupportsDuration('yearly', recurrenceInterval, eventDurationDays)}>Yearly</SelectItem>
                  </>
                )}
              </SelectContent>
            </Select>
            {!canUseRecurringSchedules && (
              <p className="mt-1 text-xs text-muted-foreground">Recurring schedules are not enabled for your package.</p>
            )}
            {errors.recurrenceRule?.daysOfWeek && (
              <p className="mt-1 text-xs text-destructive">{errors.recurrenceRule.daysOfWeek.message}</p>
            )}
            {errors.recurrenceRule?.frequency && (
              <p className="mt-1 text-xs text-destructive">{errors.recurrenceRule.frequency.message}</p>
            )}
            <p className="mt-1 text-xs text-muted-foreground">Repeat choices that would overlap this {eventDurationDays}-day event are disabled.</p>
          </div>
          <div>
            <Label className="text-xs sm:text-sm">Every</Label>
            <p className="mb-1 text-xs text-muted-foreground">How often to repeat, for example every 2 weeks.</p>
            <Input
              {...digitsInputProps}
              disabled={!canUseRecurringSchedules}
              value={String(recurrenceRule.interval ?? 1)}
              onInput={e => sanitizeDigitsInput(e)}
              onChange={e => setValue('recurrenceRule', { ...recurrenceRule, interval: Math.max(1, Number(e.target.value || 1)) }, { shouldDirty: true })}
              className="h-8 text-xs sm:h-10 sm:text-sm"
            />
          </div>
        </div>

        {recurrenceFrequency === 'weekly' && canUseRecurringSchedules && (
          <div>
            <Label className="text-xs sm:text-sm">Repeat on</Label>
            <p className="mb-1 text-xs text-muted-foreground">Pick the weekdays when this event should repeat.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {WEEK_DAYS.map(day => {
                const checked = recurrenceDays.includes(day.value);
                return (
                  <Button
                    key={day.value}
                    type="button"
                    size="sm"
                    variant={checked ? 'default' : 'outline'}
                    className="h-8 w-9 p-0 text-xs"
                    onClick={() => {
                      const nextDays = checked ? recurrenceDays.filter(value => value !== day.value) : [...recurrenceDays, day.value];
                      setValue('recurrenceRule', { ...recurrenceRule, daysOfWeek: nextDays }, { shouldDirty: true, shouldValidate: true });
                    }}
                  >
                    {day.label}
                  </Button>
                );
              })}
            </div>
          </div>
        )}

        {recurrenceFrequency === 'monthly' && canUseRecurringSchedules && (
          <div>
            <Label className="text-xs sm:text-sm">Day of month</Label>
            <p className="mb-1 text-xs text-muted-foreground">The date number to repeat on each month.</p>
            <Input
              {...digitsInputProps}
              value={recurrenceRule.dayOfMonth ?? ''}
              onInput={e => sanitizeDigitsInput(e, 2)}
              min={1}
              max={28}
              onChange={e => setValue('recurrenceRule', { ...recurrenceRule, dayOfMonth: e.target.value ? Math.min(28, Math.max(1, Number(e.target.value))) : null }, { shouldDirty: true, shouldValidate: true })}
              className="h-8 text-xs sm:h-10 sm:text-sm"
            />
            <p className="mt-1 text-xs text-muted-foreground">Limited to 1–28 so the event remains valid in every month.</p>
            {errors.recurrenceRule?.dayOfMonth && <p className="mt-1 text-xs text-destructive">{errors.recurrenceRule.dayOfMonth.message}</p>}
          </div>
        )}

        {recurrenceFrequency === 'yearly' && canUseRecurringSchedules && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label className="text-xs sm:text-sm">Month</Label>
              <p className="mb-1 text-xs text-muted-foreground">Month number, 1 to 12.</p>
              <Input
                {...digitsInputProps}
                value={recurrenceRule.monthOfYear ?? ''}
                onInput={e => sanitizeDigitsInput(e, 2)}
                min={1}
                max={12}
                onChange={e => setValue('recurrenceRule', { ...recurrenceRule, monthOfYear: e.target.value ? Math.min(12, Math.max(1, Number(e.target.value))) : null }, { shouldDirty: true, shouldValidate: true })}
                className="h-8 text-xs sm:h-10 sm:text-sm"
              />
              {errors.recurrenceRule?.monthOfYear && <p className="mt-1 text-xs text-destructive">{errors.recurrenceRule.monthOfYear.message}</p>}
            </div>
            <div>
              <Label className="text-xs sm:text-sm">Day</Label>
              <p className="mb-1 text-xs text-muted-foreground">Day number, 1 to 31.</p>
              <Input
                {...digitsInputProps}
                value={recurrenceRule.dayOfMonth ?? ''}
                onInput={e => sanitizeDigitsInput(e, 2)}
                min={1}
                max={31}
                onChange={e => setValue('recurrenceRule', { ...recurrenceRule, dayOfMonth: e.target.value ? Math.min(31, Math.max(1, Number(e.target.value))) : null }, { shouldDirty: true, shouldValidate: true })}
                className="h-8 text-xs sm:h-10 sm:text-sm"
              />
            </div>
          </div>
        )}

        {recurrenceFrequency !== 'none' && canUseRecurringSchedules && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label className="text-xs sm:text-sm">End date</Label>
              <p className="mb-1 text-xs text-muted-foreground">Stop repeating after this date.</p>
              <Input
                type="date"
                min={earliestScheduledDate}
                value={recurrenceEndsAt ? String(recurrenceEndsAt).slice(0, 10) : ''}
                onChange={e => setValue('recurrenceRule', { ...recurrenceRule, endsAt: e.target.value || null, count: null }, { shouldDirty: true, shouldValidate: true })}
                className="h-8 text-xs sm:h-10 sm:text-sm"
              />
              {errors.recurrenceRule?.endsAt && <p className="mt-1 text-xs text-destructive">{errors.recurrenceRule.endsAt.message}</p>}
            </div>
            <div>
              <Label className="text-xs sm:text-sm">Or after</Label>
              <p className="mb-1 text-xs text-muted-foreground">Stop after this many event occurrences.</p>
              <Input
                {...digitsInputProps}
                placeholder="Occurrences"
                value={recurrenceRule.count ?? ''}
                onInput={e => sanitizeDigitsInput(e, 3)}
                onChange={e => setValue('recurrenceRule', { ...recurrenceRule, count: e.target.value ? Number(e.target.value) : null, endsAt: null }, { shouldDirty: true })}
                className="h-8 text-xs sm:h-10 sm:text-sm"
              />
            </div>
          </div>
        )}
        </>
        )}
      </div>
      )}

      {/* Location */}
      <div>
        <Label htmlFor="event-location" className="text-xs sm:text-sm">Location</Label>
        <Input id="event-location" maxLength={191} {...register('location')} className="h-8 text-xs sm:h-10 sm:text-sm" />
        {errors.location && <p className="text-xs text-destructive mt-1">{errors.location.message}</p>}
      </div>

      {/* Contact Information */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="event-contact-email" className="text-xs sm:text-sm">Enquiries Email <span className="text-muted-foreground text-xs">(optional)</span></Label>
          <Input id="event-contact-email" type="email" maxLength={191} {...register('contactEmail')} placeholder="info@church.com" className="h-8 text-xs sm:h-10 sm:text-sm" />
          {errors.contactEmail && <p className="text-xs text-destructive mt-1">{errors.contactEmail.message}</p>}
        </div>
        <div>
          <Label htmlFor="event-contact-phone" className="text-xs sm:text-sm">Enquiries Phone <span className="text-muted-foreground text-xs">(optional)</span></Label>
          <Input id="event-contact-phone" type="tel" {...register('contactPhone')} placeholder="+265..." className="h-8 text-xs sm:h-10 sm:text-sm" />
        </div>
      </div>

      {/* Type / Status */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label className="text-xs sm:text-sm">Type</Label>
          <Select
            value={watch('type') || 'service'}
            onValueChange={(v) => setValue('type', v as FormValues['type'], { shouldValidate: true })}
          >
            <SelectTrigger className="h-8 text-xs sm:h-10 sm:text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="service">Service</SelectItem>
              <SelectItem value="meeting">Meeting</SelectItem>
              <SelectItem value="conference">Conference</SelectItem>
              <SelectItem value="outreach">Outreach</SelectItem>
              <SelectItem value="fellowship">Fellowship</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs sm:text-sm">Status</Label>
          <Select
            value={watch('status') || 'upcoming'}
            onValueChange={(v) => setValue('status', v as FormValues['status'], { shouldValidate: true })}
          >
            <SelectTrigger className="h-8 text-xs sm:h-10 sm:text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="upcoming">Upcoming</SelectItem>
              <SelectItem value="ongoing">Ongoing</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Image */}
      <div>
        <Label>
          Event Image <span className="text-muted-foreground text-xs">(optional)</span>
        </Label>
        {imageUrl ? (
          <div className="relative">
            <img
              src={getImageUrl(imageUrl)}
              alt="Event preview"
              className="w-full h-32 object-cover rounded-md"
            />
            <button
              type="button"
              onClick={() => { setValue('imageUrl', ''); imageFileRef.current = null; }}
              className="absolute top-1 right-1 p-1 bg-destructive text-destructive-foreground rounded-full hover:bg-destructive/90"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : (
          <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed rounded-md cursor-pointer hover:bg-accent/50 transition-colors">
            <Upload className="h-8 w-8 text-muted-foreground mb-2" />
            <span className="text-sm text-muted-foreground">Click to upload</span>
            <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
          </label>
        )}
      </div>

      {/* Requires Ticket */}
      {canUseTicketing && (
        <div className="flex items-center gap-2">
          <input
            type="checkbox"
            id="requiresTicket"
            {...register('requiresTicket')}
            className="h-4 w-4"
          />
          <Label htmlFor="requiresTicket" className="cursor-pointer">Requires Ticket</Label>
        </div>
      )}

      {requiresTicket && (
        <>
          {!watch('ticketCategories')?.length && <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id="isFree"
              {...register('isFree')}
              disabled={!canUseOnlinePayments}
              className="h-4 w-4"
            />
            <Label htmlFor="isFree" className="cursor-pointer">
              Free Event
              {!canUseOnlinePayments && <span className="ml-2 text-xs font-normal text-muted-foreground">Online paid tickets disabled</span>}
            </Label>
          </div>}

          {!isFree && canUseOnlinePayments && !watch('ticketCategories')?.length && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="event-ticket-price" className="text-xs sm:text-sm">Ticket Price</Label>
                <Input
                  id="event-ticket-price"
                  {...decimalInputProps}
                  step="0.01"
                  {...register('ticketPrice', { valueAsNumber: true })}
                  onInput={sanitizeDecimalInput}
                  className="h-8 text-xs sm:h-10 sm:text-sm"
                />
              </div>
              <div>
                <p className="text-sm font-medium">Ministry currency</p>
                <p className="text-sm text-muted-foreground">{ticketCurrency ?? 'Select a church'}</p>
              </div>
            </div>
          )}

          <TicketCategoryEditor
            categories={watch('ticketCategories') ?? []}
            onChange={categories => setValue('ticketCategories', categories, { shouldDirty: true })}
            allowPaid={canUseOnlinePayments}
            currency={ticketCurrency}
          />
          {market.isError && <p className="text-sm text-destructive">Could not load the ministry currency. <Button type="button" variant="link" onClick={() => void market.refetch()}>Retry</Button></p>}

          {categoryList.length ? (
            <div className="space-y-2 rounded-md border bg-muted/30 p-3 text-sm">
              <p className="font-medium">Total ticket capacity: {categoryCapacity}</p>
              <p className="text-muted-foreground">Calculated from active categories.</p>
              {!!defaultValues?.totalTickets && (
                <label className="flex cursor-pointer items-start gap-2">
                  <input type="checkbox" className="mt-1" checked={watch('replaceOverallTicketCap') === true}
                    onChange={event => setValue('replaceOverallTicketCap', event.target.checked ? true : undefined, { shouldDirty: true })} />
                  Replace the existing overall limit of {defaultValues.totalTickets.toLocaleString()} with category limits.
                </label>
              )}
            </div>
          ) : <div>
            <Label htmlFor="event-total-tickets" className="text-xs sm:text-sm">
              Total Tickets <span className="text-muted-foreground text-xs">(optional)</span>
            </Label>
            <Input
              id="event-total-tickets"
              {...digitsInputProps}
              placeholder="Leave empty for unlimited"
              {...register('totalTickets', { valueAsNumber: true })}
              onInput={e => sanitizeDigitsInput(e)}
              className="h-8 text-xs sm:h-10 sm:text-sm"
            />
          </div>}

          <div>
            <Label htmlFor="event-ticket-cutoff" className="text-xs sm:text-sm">
              Ticket Sales Cutoff <span className="text-muted-foreground text-xs">(optional)</span>
            </Label>
            <Input id="event-ticket-cutoff" type="datetime-local" {...register('ticketSalesCutoff')} className="h-8 text-xs sm:h-10 sm:text-sm" />
            <p className="text-xs text-muted-foreground mt-1">Stop ticket sales at this date/time</p>
          </div>

          {canUsePublicLinks && canUseGuestBooking && (
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="allowPublicTicketing"
                {...register('allowPublicTicketing')}
                className="h-4 w-4"
              />
              <Label htmlFor="allowPublicTicketing" className="cursor-pointer">
                Allow public ticket purchasing
                <span className="block text-xs text-muted-foreground font-normal">Guests can buy tickets without an account via the public event page</span>
              </Label>
            </div>
          )}
        </>
      )}

      <Button
        type="submit"
        disabled={busy}
        className="w-full bg-accent text-accent-foreground hover:bg-accent/90 h-8 text-xs sm:h-10 sm:text-sm"
      >
        {busy ? 'Saving…' : submitLabel}
      </Button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// EventsPage
// ---------------------------------------------------------------------------
export default function EventsPage() {
  const [createOpen, setCreateOpen] = useState(false);
  const [editEvent, setEditEvent] = useState<ChurchEvent | null>(null);
  const openEventEditor = async (event: ChurchEvent) => {
    try {
      setEditEvent({ ...event, ...await eventsService.getOne(event.id) });
    } catch {
      toast.error('Could not load the event for editing.');
    }
  };
  const [pendingScheduleUpdate, setPendingScheduleUpdate] = useState<(FormValues & { removeScheduleSource?: boolean }) | null>(null);
  const [deleteEvent, setDeleteEvent] = useState<ChurchEvent | null>(null);
  const [expandImage, setExpandImage] = useState<string | null>(null);
  const [viewEvent, setViewEvent] = useState<ChurchEvent | null>(null);
  const [certificateEvent, setCertificateEvent] = useState<ChurchEvent | null>(null);
  const [programEvent, setProgramEvent] = useState<ChurchEvent | null>(null);
  const [bookingActivity, setBookingActivity] = useState<BookingActivity | null>(null);
  const [shareEvent, setShareEvent] = useState<ChurchEvent | null>(null);
  const [selectedShareChurchIds, setSelectedShareChurchIds] = useState<string[]>([]);
  const [paymentConfirm, setPaymentConfirm] = useState<{ event: ChurchEvent; details: any } | null>(null);
  const [categoryBooking, setCategoryBooking] = useState<{ event: ChurchEvent; categoryId: string; quantity: number } | null>(null);
  const [categoryBookingPending, setCategoryBookingPending] = useState(false);
  const [copiedEventId, setCopiedEventId] = useState<string | null>(null);
  const [churchFilter, setChurchFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [appliedFilters, setAppliedFilters] = useState({ church: 'all', status: 'all', startDate: '', endDate: '' });

  const { hasPermission } = useRole();
  const hasEventsFeature = useHasFeature(PACKAGE_FEATURES.EVENTS_MANAGEMENT);
  const hasEventPublicLinksFeature = useHasFeature(PACKAGE_FEATURES.EVENT_PUBLIC_LINKS);
  const hasEventQrCodesFeature = useHasFeature(PACKAGE_FEATURES.EVENT_QR_CODES);
  const hasEventMemberBookingFeature = useHasFeature(PACKAGE_FEATURES.EVENT_MEMBER_BOOKING);
  const hasEventGuestBookingFeature = useHasFeature(PACKAGE_FEATURES.EVENT_GUEST_BOOKING);
  const hasEventTicketingFeature = useHasFeature(PACKAGE_FEATURES.EVENT_TICKETING);
  const hasEventOnlinePaymentsFeature = useHasFeature(PACKAGE_FEATURES.EVENT_ONLINE_PAYMENTS);
  const hasEventReportsFeature = useHasFeature(PACKAGE_FEATURES.EVENT_REPORTS);
  const hasAttendanceFeature = useHasFeature('attendance_tracking');
  const hasEventAttendanceFeature = useHasFeature(PACKAGE_FEATURES.EVENT_ATTENDANCE);
  const hasEventCertificatesFeature = useHasFeature(PACKAGE_FEATURES.EVENT_CERTIFICATES);
  const canManageEventCertificates = hasEventCertificatesFeature && hasPermission('event_certificates:manage');
  const hasSchedulerCreationFeature = useHasFeature(PACKAGE_FEATURES.SCHEDULER_EVENT_CREATION);
  const hasSchedulerRecurringFeature = useHasFeature(PACKAGE_FEATURES.SCHEDULER_RECURRING_EVENTS);
  const canBookResources = useHasFeature(PACKAGE_FEATURES.SCHEDULER_RESOURCE_BOOKING) && hasPermission('resource_booking:request');
  const user = useAuthStore((state) => state.user);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const isMember = user?.roleName === 'member';

  const { data: eventsResponse, isLoading } = useQuery({
    queryKey: ['events', appliedFilters.church, appliedFilters.status, appliedFilters.startDate, appliedFilters.endDate],
    queryFn: () => {
      const churchId = appliedFilters.church !== 'all' ? appliedFilters.church : undefined;
      const params: any = {};
      if (appliedFilters.startDate) params.startDate = appliedFilters.startDate;
      if (appliedFilters.endDate) params.endDate = appliedFilters.endDate;
      params.status = appliedFilters.status;
      return eventsService.getAll(churchId, params);
    },
    staleTime: 5 * 60 * 1000,
  });

  const flattenGrouped = (resp: any): any[] => {
    if (!resp) return [];
    if (Array.isArray(resp)) return resp.flatMap((g: any) => g.posts || []);
    return Object.values(resp as Record<string, any>).flatMap((g: any) =>
      Array.isArray(g) ? g : (g?.posts || [])
    );
  };

  const events = flattenGrouped(eventsResponse);
  const groupedEvents = eventsResponse ?? [];

  const { data: eventSchedulesResponse } = useQuery({
    queryKey: ['event-schedules', appliedFilters.church],
    queryFn: () => eventsService.getAll(
      appliedFilters.church !== 'all' ? appliedFilters.church : undefined,
      { status: 'schedule' },
    ),
    enabled: !isMember && appliedFilters.status === 'draft',
    staleTime: 5 * 60 * 1000,
  });
  const editableEventSchedules = flattenGrouped(eventSchedulesResponse).filter(schedule =>
    (schedule.scheduledEvent?.occurrences ?? []).some((occurrence: any) =>
      Boolean(occurrence.generatedSourceId)
      && (occurrence.status === 'pending' || occurrence.status === 'failed'),
    ),
  );

  const { data: churches = [] } = useQuery({
    queryKey: ['churches'],
    queryFn: async () => {
      const { data } = await apiClient.get('/churches/select');
      return data.data || [];
    },
    enabled: !isMember,
  });

  const eventLimit = useCheckLimit('max_events_per_month', events.length);

  // Mutations
  const createMutation = useMutation({
    mutationFn: (dto: FormValues) => {
      if (!eventLimit.allowed) throw new Error(eventLimit.message);
      return eventsService.create(dto);
    },
    onSuccess: (created) => {
      toast.success('Event created');
      qc.invalidateQueries({ queryKey: ['events'] });
      setCreateOpen(false);
      if (canBookResources && created?.recordType !== 'scheduled_source') setBookingActivity({ type: 'event', id: created.id, churchId: created.churchId, title: created.title, startsAt: `${created.date.slice(0, 10)}T${created.time}:00`, endsAt: created.endTime ? `${created.endDate.slice(0, 10)}T${created.endTime}:00` : undefined });
    },
    onError: (err: any) => toast.error(err.response?.data?.message || err.message || 'Failed to create event'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: Partial<FormValues> & { removeScheduleSource?: boolean } }) => {
      const isDraftOccurrence = editEvent?.recordType === 'scheduled_occurrence'
        || Boolean(editEvent?.scheduledOccurrenceId || editEvent?.sourceEventId);
      if (!isDraftOccurrence) return eventsService.update(id, dto);
      const {
        deliveryMode: _deliveryMode,
        schedulePattern: _schedulePattern,
        occurrenceDates: _occurrenceDates,
        occurrenceRanges: _occurrenceRanges,
        recurrenceRule: _recurrenceRule,
        ...occurrenceDto
      } = dto;
      return eventsService.update(id, occurrenceDto);
    },
    onSuccess: () => {
      toast.success('Event updated');
      setPendingScheduleUpdate(null);
      qc.invalidateQueries({ queryKey: ['events'] });
      setEditEvent(null);
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Failed to update'),
  });

  const requestEventUpdate = (dto: FormValues) => {
    if (editEvent?.recordType !== 'scheduled_source') {
      updateMutation.mutate({ id: editEvent!.id, dto });
      return;
    }
    const removesSchedule = dto.deliveryMode === 'scheduled'
      && dto.schedulePattern === 'custom_dates'
      && dto.occurrenceRanges.length === 0;
    setPendingScheduleUpdate(removesSchedule
      ? { ...dto, deliveryMode: 'now', removeScheduleSource: true, schedulePattern: 'repeat', recurrenceRule: null }
      : dto);
  };

  const deleteMutation = useMutation({
    mutationFn: eventsService.delete,
    onSuccess: () => {
      toast.success(deleteEvent?.status === 'cancelled' ? 'Event permanently deleted' : deleteEvent?.publicationStatus === 'draft' ? 'Draft event deleted' : 'Event cancelled');
      qc.invalidateQueries({ queryKey: ['events'] });
      setDeleteEvent(null);
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Failed to update event'),
  });

  // Permissions
  const canCreate = hasPermission('events:create') && hasEventsFeature;
  const canUpdate = hasPermission('events:update') && hasEventsFeature;
  const canReadProgram = hasPermission('programs:read') && hasEventsFeature;
  const canManageProgram = hasPermission('programs:manage') && hasEventsFeature;
  const canSendProgram = hasPermission('programs:send') && hasEventsFeature;
  const canDelete = hasPermission('events:delete') && hasEventsFeature;
  const canViewTickets = hasPermission('tickets:read') && hasEventReportsFeature;
  const canViewAllTickets = hasPermission('tickets:create') && hasEventReportsFeature;
  const canSharePublicEvents = hasEventPublicLinksFeature && hasEventGuestBookingFeature;
  const canGenerateEventQr = hasEventQrCodesFeature && canSharePublicEvents;
  const canCreateSchedule = hasSchedulerCreationFeature;
  const canUpdateSchedule = hasSchedulerCreationFeature;
  const canDeleteSchedule = hasSchedulerCreationFeature;
  const canUseRecurringSchedules = canCreateSchedule && hasSchedulerRecurringFeature;
  const canUpdateRecurringSchedules = canUpdateSchedule && hasSchedulerRecurringFeature;

  // Feature gate
  if (!isMember && !hasEventsFeature) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-heading text-2xl font-bold">Events</h1>
          <p className="text-sm text-muted-foreground">Manage church events and ticketing</p>
        </div>
        <Alert className="border-amber-200 bg-amber-50">
          <Lock className="h-4 w-4 text-amber-600" />
          <AlertDescription className="text-amber-800">
            Events Management is not available in your current package.{' '}
            <Link to="/dashboard/packages" className="font-medium underline">Upgrade now</Link>
            {' '}to unlock event management features.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  // Ticket booking eligibility
  const canBookTicket = (event: ChurchEvent): boolean => {
    if (event.status === 'completed' || event.status === 'cancelled') return false;
    if (event.ticketSalesCutoff && new Date(event.ticketSalesCutoff) < new Date()) return false;
    if (event.totalTickets && event.ticketsSold >= event.totalTickets) return false;
    if (new Date(event.endDate) < new Date()) return false;
    return true;
  };

  // Ticket actions
  const handleFreeTicket = async (event: ChurchEvent, categoryId?: string) => {
    const id = toast.loading('Generating ticket…');
    try {
      const ticket = await eventsService.bookTicket({ eventId: event.id, categoryId });
      toast.success('Ticket generated. Downloading PDF...', { id });
      qc.invalidateQueries({ queryKey: ['events'] });
      eventsService.downloadTicket(ticket.id, ticket.ticketNumber).catch((err: any) => {
        toast.error(err.response?.data?.message || 'Ticket created, but PDF download failed');
      });
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to generate ticket', { id });
    }
  };

  const handleDownloadTicket = async (event: ChurchEvent) => {
    if (!event.userTicketId || !event.userTicketNumber) return;
    const id = toast.loading('Downloading ticket…');
    try {
      await eventsService.downloadTicket(event.userTicketId, event.userTicketNumber);
      toast.success('Ticket downloaded', { id });
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to download ticket', { id });
    }
  };

  const handlePayment = async (event: ChurchEvent, categoryId?: string, quantity = 1) => {
    try {
      const response = await paymentService.initializePayment({
        eventId: event.id,
        categoryId,
        quantity,
      });
      setPaymentConfirm({ event, details: response });
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Payment initialization failed');
    }
  };

  const proceedToPayment = () => {
    if (paymentConfirm?.details?.authorization_url) {
      window.location.href = paymentConfirm.details.authorization_url;
    }
  };

  // Share helpers
  const getEventShareChurches = (event: ChurchEvent): Array<{ id: string; name: string }> => {
    const eventChurches = event.availableChurches?.map(church => ({ id: church.id, name: church.name })) ?? [];
    if (eventChurches.length > 0) return eventChurches;
    if (event.churchId && event.churchName) return [{ id: event.churchId, name: event.churchName }];
    return churches.map((church: any) => ({ id: church.id, name: church.name }));
  };

  const openShareDialog = (event: ChurchEvent) => {
    const options = getEventShareChurches(event);
    setShareEvent(event);
    setSelectedShareChurchIds(options.map(church => church.id));
  };

  const toggleShareChurch = (churchId: string, checked: boolean) => {
    setSelectedShareChurchIds(prev => checked
      ? [...prev, churchId].filter((id, index, arr) => arr.indexOf(id) === index)
      : prev.filter(id => id !== churchId));
  };

  const shareChurches = shareEvent ? getEventShareChurches(shareEvent) : [];
  const qrEventUrl = shareEvent && selectedShareChurchIds.length > 0
    ? buildPublicEventUrl(shareEvent.id, user?.subdomain, selectedShareChurchIds)
    : '';
  const qrImageUrl = qrEventUrl
    ? `https://api.qrserver.com/v1/create-qr-code/?size=320x320&margin=16&data=${encodeURIComponent(qrEventUrl)}`
    : '';

  const copyEventLink = async () => {
    if (!qrEventUrl || !shareEvent) return;
    await navigator.clipboard.writeText(qrEventUrl);
    setCopiedEventId(shareEvent.id);
    toast.success('Event link copied');
    setTimeout(() => setCopiedEventId(null), 2000);
  };

  const shareWhatsApp = (event: ChurchEvent) => {
    if (!qrEventUrl) {
      toast.error('Select at least one church');
      return;
    }
    const text = encodeURIComponent(`Join our church event: ${event.title}\n${qrEventUrl}`);
    window.open(`https://wa.me/?text=${text}`, '_blank');
  };

  const shareFacebook = () => {
    if (!qrEventUrl) {
      toast.error('Select at least one church');
      return;
    }
    const url = encodeURIComponent(qrEventUrl);
    window.open(`https://www.facebook.com/sharer/sharer.php?u=${url}`, '_blank');
  };

  const downloadEventQrPng = async () => {
    if (!shareEvent || !qrImageUrl) return;
    try {
      const response = await fetch(qrImageUrl);
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `${safeFileName(shareEvent.title)}-event-qr.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
    } catch {
      toast.error('Failed to download PNG');
    }
  };

  const downloadEventQrPdf = async () => {
    if (!shareEvent || !qrImageUrl) return;
    try {
      const response = await fetch(qrImageUrl);
      const blob = await response.blob();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(22);
      doc.text(shareEvent.title || 'Church Event', 105, 30, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      doc.text('Scan this QR code to open the event page.', 105, 42, { align: 'center' });
      doc.addImage(dataUrl, 'PNG', 55, 55, 100, 100);
      const lines = doc.splitTextToSize(qrEventUrl, 160);
      doc.setFontSize(9);
      doc.text(lines, 105, 172, { align: 'center' });
      doc.save(`${safeFileName(shareEvent.title)}-event-qr.pdf`);
    } catch {
      toast.error('Failed to download PDF');
    }
  };

  // Edit default values helper — ensures consistent date formatting
  const buildEditDefaults = (e: ChurchEvent): Partial<FormValues> => ({
    title: e.title,
    description: e.description ?? '',
    date: e.recordType === 'scheduled_source'
      ? scheduleInputInTimeZone(
          e.scheduledEvent?.occurrences?.find(occurrence => Boolean(occurrence.generatedSourceId) && (occurrence.status === 'pending' || occurrence.status === 'failed'))?.occurrenceStartAt || e.date,
          e.scheduledEvent?.timezone || 'UTC',
        )
      : new Date(e.date).toISOString().split('T')[0],
    endDate: new Date(e.endDate).toISOString().split('T')[0],
    time: e.time,
    endTime: e.endTime || e.time,
    location: e.location,
    contactEmail: (e as any).contactEmail ?? '',
    contactPhone: (e as any).contactPhone ?? '',
    type: e.type,
    status: e.status,
    churchId: e.churchId,
    requiresTicket: e.requiresTicket,
    isFree: e.isFree,
    allowPublicTicketing: (e as any).allowPublicTicketing ?? false,
    ticketPrice: e.ticketPrice,
    ticketCategories: e.ticketCategories?.map(({ id, name, description, priceMinor, capacity, archivedAt }) =>
      ({ id, name, description, priceMinor, capacity, archived: Boolean(archivedAt) })),
    currency: e.currency === 'KSH' ? 'KES' : e.currency,
    totalTickets: e.totalTickets,
    ticketSalesCutoff: e.ticketSalesCutoff
      ? new Date(e.ticketSalesCutoff).toISOString().slice(0, 16)
      : undefined,
    imageUrl: e.imageUrl ?? undefined,
    scopeType: e.scopeType || 'one_church',
    churchIds: e.availableChurchIds || e.linkedChurches?.map(link => link.churchId) || [],
    deliveryMode: e.scheduledEvent ? 'scheduled' : 'now',
    schedulePattern: e.scheduledEvent && !e.scheduledEvent.recurrenceRuleId && (e.scheduledEvent.occurrences?.length ?? 0) > 0
      ? 'custom_dates'
      : 'repeat',
    occurrenceDates: [],
    occurrenceRanges: e.scheduledEvent?.occurrences
      ?.filter(occurrence => Boolean(occurrence.generatedSourceId) && (occurrence.status === 'pending' || occurrence.status === 'failed'))
      .map(occurrence => ({
      startDate: scheduleInputInTimeZone(occurrence.occurrenceStartAt, e.scheduledEvent?.timezone || 'UTC'),
      endDate: scheduleInputInTimeZone(occurrence.occurrenceEndAt, e.scheduledEvent?.timezone || 'UTC'),
      startTime: scheduleTimeInTimeZone(occurrence.occurrenceStartAt, e.scheduledEvent?.timezone || 'UTC'),
      endTime: scheduleTimeInTimeZone(occurrence.occurrenceEndAt, e.scheduledEvent?.timezone || 'UTC'),
    })) ?? [],
    recurrenceRule: e.recurrenceRule ? { ...defaultRecurrenceRule(), ...e.recurrenceRule } : defaultRecurrenceRule(),
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-heading text-xl sm:text-2xl font-bold">Events</h1>
          <p className="text-xs sm:text-sm text-muted-foreground">{events.length} total events</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!isMember && (
            <div className="flex flex-wrap gap-2 items-end">
              {churches.length > 1 && (
              <div>
                <Label className="text-xs">Church</Label>
                <Select value={churchFilter} onValueChange={setChurchFilter}>
                  <SelectTrigger className="w-36 sm:w-40 h-8 text-xs sm:h-9 sm:text-sm">
                    <SelectValue placeholder="Filter by church" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Churches</SelectItem>
                    {churches.map((church: any) => (
                      <SelectItem key={church.id} value={church.id}>{church.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              )}
              <div>
                <Label className="text-xs">Status</Label>
                <Select
                  value={statusFilter}
                  onValueChange={value => {
                    setStatusFilter(value);
                    setAppliedFilters(current => ({ ...current, status: value }));
                  }}
                >
                  <SelectTrigger className="w-36 sm:w-40 h-8 text-xs sm:h-9 sm:text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="current">Current</SelectItem>
                    <SelectItem value="upcoming">Upcoming</SelectItem>
                    <SelectItem value="ongoing">Ongoing</SelectItem>
                    <SelectItem value="completed">Completed</SelectItem>
                    <SelectItem value="cancelled">Cancelled</SelectItem>
                    {!isMember && <SelectItem value="draft">Draft</SelectItem>}
                    <SelectItem value="all">All Statuses</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Start Date</Label>
                <Input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="w-36 sm:w-40 h-8 text-xs sm:h-9 sm:text-sm" />
              </div>
              <div>
                <Label className="text-xs">End Date</Label>
                <Input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className="w-36 sm:w-40 h-8 text-xs sm:h-9 sm:text-sm" />
              </div>
              <Button 
                size="sm"
                onClick={() => setAppliedFilters({ church: churchFilter, status: statusFilter, startDate, endDate })}
                className="bg-accent text-accent-foreground hover:bg-accent/90 h-8 text-xs sm:h-9 sm:text-sm"
              >
                Apply
              </Button>
              <Button 
                size="sm"
                variant="outline"
                className="h-8 text-xs sm:h-9 sm:text-sm"
                onClick={() => {
                  setChurchFilter('all');
                  setStatusFilter('all');
                  setStartDate('');
                  setEndDate('');
                  setAppliedFilters({ church: 'all', status: 'all', startDate: '', endDate: '' });
                }}
              >
                Clear
              </Button>
            </div>
          )}
          <ExportImportButtons
            data={events.map((e) => ({
              title: e.title,
              date: new Date(e.date).toLocaleDateString(),
              time: e.time,
              location: e.location,
              type: e.type,
              status: e.status,
              church: eventAvailabilityLabel(e),
              requiresTicket: e.requiresTicket ? 'Yes' : 'No',
              ticketPrice: e.ticketPrice || 0,
              ticketsSold: e.ticketsSold || 0,
            }))}
            filename="events"
            headers={[
              { label: 'Title', key: 'title' },
              { label: 'Date', key: 'date' },
              { label: 'Time', key: 'time' },
              { label: 'Location', key: 'location' },
              { label: 'Type', key: 'type' },
              { label: 'Status', key: 'status' },
              { label: 'Churches', key: 'church' },
              { label: 'Requires Ticket', key: 'requiresTicket' },
              { label: 'Ticket Price', key: 'ticketPrice' },
              { label: 'Tickets Sold', key: 'ticketsSold' },
            ]}
            pdfTitle="Events Report"
          />
          {appliedFilters.status === 'draft' && canUpdate && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="h-8 gap-2 text-xs sm:h-9 sm:text-sm">
                  <Calendar className="h-4 w-4" /> Edit Scheduler
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                {editableEventSchedules.length === 0 ? (
                  <DropdownMenuItem disabled>No schedules with draft events</DropdownMenuItem>
                ) : editableEventSchedules.map(schedule => (
                  <DropdownMenuItem key={schedule.id} onClick={() => void openEventEditor(schedule)} className="items-start">
                    <Calendar className="mr-2 mt-0.5 h-4 w-4 shrink-0" />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{schedule.title}</span>
                      <span className="block text-xs text-muted-foreground">Edits remaining draft events only</span>
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {canCreate && (
            <Dialog open={createOpen} onOpenChange={setCreateOpen}>
              <DialogTrigger asChild>
                <Button className="bg-accent text-accent-foreground hover:bg-accent/90 gap-2 h-8 text-xs sm:h-9 sm:text-sm">
                  <Plus className="h-3.5 w-3.5 sm:h-4 sm:w-4" /> Create Event
                </Button>
              </DialogTrigger>
              <DialogContent className="w-[calc(100vw-1.5rem)] max-w-none sm:max-w-3xl lg:max-w-5xl max-h-[92vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle className="font-heading text-sm sm:text-base">Create Event</DialogTitle>
                </DialogHeader>
                <EventForm
                  churches={churches}
                  canUseTicketing={hasEventTicketingFeature}
                  canUsePublicLinks={hasEventPublicLinksFeature}
                  canUseGuestBooking={hasEventGuestBookingFeature}
                  canUseOnlinePayments={hasEventOnlinePaymentsFeature}
                  canCreateSchedule={canCreateSchedule}
                  canUseRecurringSchedules={canUseRecurringSchedules}
                  canDeleteSchedule={true}
                  onSubmit={(v) => {
                    console.log('Event form values:', v);
                    createMutation.mutate(v);
                  }}
                  isPending={createMutation.isPending}
                  submitLabel="Create Event"
                />
              </DialogContent>
            </Dialog>
          )}
        </div>
      </div>

      {/* Events grid */}
      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <div className="h-6 w-6 animate-spin rounded-full border-4 border-accent border-t-transparent" />
        </div>
      ) : groupedEvents.length > 0 ? (
        groupedEvents.map((group: any) => (
          <div key={group.label} className="space-y-3">
            <h3 className="text-sm font-semibold text-muted-foreground">{group.label}</h3>
            <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {group.posts.map((event: any) => (
            <Card key={event.id} className="hover:shadow-md transition-shadow">
              {event.imageUrl && (
                <img
                  src={getImageUrl(event.imageUrl)}
                  alt={event.title}
                  className="w-full h-32 object-cover cursor-pointer rounded-t-lg"
                  onClick={() => setExpandImage(getImageUrl(event.imageUrl))}
                  loading="lazy"
                />
              )}
              <CardContent className="p-3">
                {/* Badges + actions row */}
                <div className="flex flex-wrap items-start justify-between gap-1 mb-2">
                  <div className="flex gap-1">
                    <Badge variant={statusVariant(event.status)} className="text-xs">{event.status}</Badge>
                    <Badge variant={event.publicationStatus === 'draft' ? 'secondary' : 'outline'} className="text-xs capitalize">{event.publicationStatus}</Badge>
                    <Badge variant="outline" className="text-xs capitalize">{event.type}</Badge>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-7 w-7">
                        <MoreHorizontal className="h-4 w-4" />
                        <span className="sr-only">Event actions</span>
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="start"
                      side="bottom"
                      collisionPadding={12}
                      className="w-48 min-w-0 max-w-[var(--radix-dropdown-menu-content-available-width)] max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto overscroll-contain"
                    >
                      <DropdownMenuItem className="gap-2" onClick={() => setViewEvent(event)}>
                        <Eye className="h-4 w-4" />
                        View Details
                      </DropdownMenuItem>
                      {canReadProgram && (event.program || canManageProgram) && (
                        <DropdownMenuItem className="gap-2" onClick={() => setProgramEvent(event)}>
                          <ClipboardList className="h-4 w-4" /> {event.program ? 'View program' : 'Add program'}
                        </DropdownMenuItem>
                      )}
                      {canBookResources && event.status !== 'cancelled' && event.recordType !== 'scheduled_source' && <DropdownMenuItem className="gap-2" onClick={() => setBookingActivity({ type: 'event', id: event.id, churchId: event.churchId, title: event.title, startsAt: `${event.date.slice(0, 10)}T${event.time}:00`, endsAt: event.endTime ? `${event.endDate.slice(0, 10)}T${event.endTime}:00` : undefined })}>Book resources</DropdownMenuItem>}
                      {canManageEventCertificates && event.status !== 'cancelled' && event.recordType !== 'scheduled_source' && (
                        <DropdownMenuItem className="gap-2" onClick={() => setCertificateEvent(event)}>
                          <FileText className="h-4 w-4" /> Certificates
                        </DropdownMenuItem>
                      )}
                      {hasPermission('attendance:read') && hasAttendanceFeature && hasEventAttendanceFeature && (
                        <DropdownMenuItem className="gap-2" onClick={() => navigate(`/dashboard/attendance?tab=events&eventId=${encodeURIComponent(event.id)}`)}>
                          <QrCode className="h-4 w-4" /> Add attendance
                        </DropdownMenuItem>
                      )}
                      {event.publicationStatus !== 'draft' && event.requiresTicket && canViewAllTickets && (
                        <DropdownMenuItem className="gap-2" onClick={() => navigate(`/dashboard/events/${event.id}/tickets`)}>
                          <Ticket className="h-4 w-4" />
                          Tickets
                        </DropdownMenuItem>
                      )}
                      {event.publicationStatus !== 'draft' && event.allowPublicTicketing && event.status !== 'cancelled' && (canSharePublicEvents || canGenerateEventQr) && (
                        <>
                          <DropdownMenuSeparator />
                          {canSharePublicEvents && (
                            <DropdownMenuItem className="gap-2" onClick={() => openShareDialog(event)}>
                              <Copy className="h-4 w-4" />
                              Public Link
                            </DropdownMenuItem>
                          )}
                          {canGenerateEventQr && (
                            <DropdownMenuItem className="gap-2" onClick={() => openShareDialog(event)}>
                              <QrCode className="h-4 w-4" />
                              QR Code
                            </DropdownMenuItem>
                          )}
                          {canSharePublicEvents && (
                            <DropdownMenuItem className="gap-2" onClick={() => openShareDialog(event)}>
                              <Share2 className="h-4 w-4" />
                              Share Event
                            </DropdownMenuItem>
                          )}
                        </>
                      )}
                      {(canUpdate || canDelete) && <DropdownMenuSeparator />}
                      {canUpdate && (
                        <DropdownMenuItem className="gap-2" onClick={() => void openEventEditor(event)}>
                          <Pencil className="h-4 w-4" />
                          {event.publicationStatus === 'draft' ? 'Edit draft' : 'Edit Event'}
                        </DropdownMenuItem>
                      )}
                      {canDelete && (
                        <DropdownMenuItem className="gap-2 text-destructive focus:text-destructive" onClick={() => setDeleteEvent(event)}>
                          <Trash2 className="h-4 w-4" />
                          {event.publicationStatus === 'draft' ? 'Delete draft' : event.status === 'cancelled' ? 'Delete Event' : 'Cancel Event'}
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                {/* Title */}
                <h3 className="font-heading font-semibold text-sm mb-1.5">{event.title}</h3>
                <p className="mb-2 truncate text-xs text-muted-foreground">{eventAvailabilityLabel(event)}</p>

                {/* Meta */}
                <div className="space-y-1 text-xs text-muted-foreground">
                  <div className="flex items-center gap-1.5">
                    <Calendar className="h-3 w-3" />
                    {new Date(event.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}
                  </div>
                  <div className="flex items-center gap-1.5"><Clock className="h-3 w-3" />{event.time}</div>
                  <div className="flex items-center gap-1.5"><MapPin className="h-3 w-3" />{event.location}</div>
                  {event.requiresTicket && (
                    <div className="flex items-center gap-1.5">
                      <Ticket className="h-3 w-3" />
                      {event.ticketCategories?.length ? 'Ticket categories available' : event.isFree ? 'Free' : `${event.currency} ${event.ticketPrice}`}
                    </div>
                  )}
                </div>

                {/* Member: download existing free ticket */}
                {event.requiresTicket && event.isFree && isMember && hasEventMemberBookingFeature && event.userHasTicket && (
                  <Button
                    size="sm" variant="outline"
                    className="w-full mt-2 h-7 text-xs"
                    onClick={() => handleDownloadTicket(event)}
                  >
                    <Ticket className="h-3 w-3 mr-1" /> Download
                  </Button>
                )}

                {/* Member: get free ticket */}
                {event.requiresTicket && !!event.ticketCategories?.length && isMember && hasEventMemberBookingFeature && canBookTicket(event) && (
                  <Button size="sm" className="mt-2 w-full" onClick={() => setCategoryBooking({ event, categoryId: '', quantity: 1 })}>
                    <Ticket className="mr-1 h-4 w-4" /> Choose ticket category
                  </Button>
                )}
                {event.requiresTicket && !event.ticketCategories?.length && event.isFree && isMember && hasEventMemberBookingFeature && !event.userHasTicket && canBookTicket(event) && (
                  <Button
                    size="sm"
                    className="w-full mt-2 h-7 text-xs bg-accent text-accent-foreground hover:bg-accent/90"
                    onClick={() => handleFreeTicket(event)}
                  >
                    <Ticket className="h-3 w-3 mr-1" /> Get Ticket
                  </Button>
                )}

                {/* Member: view paid ticket */}
                {event.requiresTicket && !event.isFree && canViewTickets && hasEventMemberBookingFeature && event.userHasTicket && canBookTicket(event) && (
                  <Button
                    size="sm" variant="outline"
                    className="w-full mt-2 h-7 text-xs"
                    onClick={() => navigate(`/dashboard/my-tickets?eventId=${event.id}`)}
                  >
                    <Eye className="h-3 w-3 mr-1" /> My Ticket
                  </Button>
                )}

                {/* Member: pay for ticket */}
                {event.requiresTicket && !event.ticketCategories?.length && !event.isFree && isMember && hasEventMemberBookingFeature && hasEventOnlinePaymentsFeature && !event.userHasTicket && canBookTicket(event) && (
                  <Button
                    size="sm"
                    className="w-full mt-2 h-7 text-xs bg-accent text-accent-foreground hover:bg-accent/90"
                    onClick={() => handlePayment(event)}
                  >
                    <Wallet className="h-3 w-3 mr-1" /> Pay {event.currency} {event.ticketPrice}
                  </Button>
                )}

              </CardContent>
            </Card>
              ))}
            </div>
          </div>
        ))
      ) : (
        <div className="text-center py-12 text-muted-foreground">
          <Calendar className="h-10 w-10 mx-auto mb-2 opacity-50" />
          <p>{canCreate ? 'No events yet. Create your first event!' : 'No events scheduled.'}</p>
        </div>
      )}

      {/* Edit Dialog — key prop forces full remount so useEffect fires fresh */}
      <Dialog open={!!shareEvent} onOpenChange={open => !open && setShareEvent(null)}>
        <DialogContent className="max-w-md max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base sm:text-lg">Public Event Link</DialogTitle>
          </DialogHeader>
          {shareEvent && (
            <div className="space-y-4">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-3">
                  <Label className="text-xs">Churches for this link</Label>
                  <span className="text-[11px] text-muted-foreground">
                    {selectedShareChurchIds.length} selected
                  </span>
                </div>
                <div className="max-h-44 overflow-y-auto rounded-md border">
                  {shareChurches.map(church => {
                    const checked = selectedShareChurchIds.includes(church.id);
                    return (
                      <label
                        key={church.id}
                        className="flex cursor-pointer items-center gap-2 border-b px-3 py-2 text-sm last:border-b-0 hover:bg-muted/50"
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={value => toggleShareChurch(church.id, value === true)}
                        />
                        <span className="min-w-0 flex-1 truncate">{church.name}</span>
                      </label>
                    );
                  })}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  The public event page will only show the churches checked here.
                </p>
              </div>
              {canGenerateEventQr && (
                <div className="rounded-lg border bg-muted/30 p-4 text-center">
                  {qrImageUrl ? (
                    <img
                      src={qrImageUrl}
                      alt={`${shareEvent.title} event QR code`}
                      className="mx-auto h-64 w-64 rounded-md bg-white p-2"
                    />
                  ) : (
                    <div className="flex h-64 items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground">
                      Select at least one church to generate the QR code.
                    </div>
                  )}
                </div>
              )}
              <div className="space-y-1">
                <p className="text-sm font-semibold leading-snug">{shareEvent.title}</p>
                <p className="break-all rounded-md bg-muted p-3 text-xs text-muted-foreground">
                  {qrEventUrl || 'No link generated yet.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!qrEventUrl}
                  onClick={copyEventLink}
                >
                  {copiedEventId === shareEvent.id ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
                  Copy Link
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => shareWhatsApp(shareEvent)}>
                  <Share2 className="mr-2 h-4 w-4" />
                  WhatsApp
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={shareFacebook}>
                  <Share2 className="mr-2 h-4 w-4" />
                  Facebook
                </Button>
                {canGenerateEventQr && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="outline" size="sm" disabled={!qrEventUrl}>
                        <Download className="mr-2 h-4 w-4" />
                        Download QR
                        <ChevronDown className="ml-2 h-3.5 w-3.5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                      <DropdownMenuItem onClick={downloadEventQrPng}>
                        <ImageIcon className="mr-2 h-4 w-4" />
                        Download PNG
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={downloadEventQrPdf}>
                        <FileText className="mr-2 h-4 w-4" />
                        Download PDF
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!editEvent} onOpenChange={(open) => { if (!open) setEditEvent(null); }}>
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-none sm:max-w-3xl lg:max-w-5xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-heading text-sm sm:text-base">
              {editEvent?.recordType === 'scheduled_source' ? 'Edit Event Schedule' : editEvent?.publicationStatus === 'draft' ? 'Edit Draft Event' : 'Edit Event'}
            </DialogTitle>
          </DialogHeader>
          {editEvent?.recordType === 'scheduled_source' && (
            <p className="rounded-md border bg-muted/30 p-3 text-sm text-muted-foreground">
              Changes apply only to events that are still drafts. Published events, bookings, tickets, and attendance remain unchanged.
            </p>
          )}
          {editEvent && (
            <EventForm
              key={editEvent.id}
              churches={churches}
              defaultValues={buildEditDefaults(editEvent)}
              canUseTicketing={hasEventTicketingFeature}
                      canUsePublicLinks={hasEventPublicLinksFeature}
                      canUseGuestBooking={hasEventGuestBookingFeature}
                      canUseOnlinePayments={hasEventOnlinePaymentsFeature}
                      canCreateSchedule={canUpdateSchedule}
                      canUseRecurringSchedules={canUpdateRecurringSchedules}
              canDeleteSchedule={canDeleteSchedule}
              isDraftOccurrence={editEvent.recordType === 'scheduled_occurrence' || Boolean(editEvent.scheduledOccurrenceId || editEvent.sourceEventId)}
              allowEmptySchedule={editEvent.recordType === 'scheduled_source'}
              onSubmit={requestEventUpdate}
              isPending={updateMutation.isPending}
              submitLabel="Save Changes"
            />
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!pendingScheduleUpdate} onOpenChange={open => { if (!open) setPendingScheduleUpdate(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pendingScheduleUpdate?.deliveryMode === 'now' ? 'Remove event scheduler?' : 'Save event schedule changes?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingScheduleUpdate?.deliveryMode === 'now'
                ? 'No draft occurrences remain. Saving will remove this scheduler and its unpublished drafts. Published events, bookings, tickets, and attendance will not be changed.'
                : 'Dates removed from the scheduler and their unpublished draft events will be deleted. Published events, bookings, tickets, and attendance will not be changed.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={updateMutation.isPending}
              onClick={() => {
                if (editEvent && pendingScheduleUpdate) {
                  updateMutation.mutate({ id: editEvent.id, dto: pendingScheduleUpdate });
                }
              }}
            >
              Save schedule
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Cancel Dialog */}
      <AlertDialog open={!!deleteEvent} onOpenChange={(open) => { if (!open) setDeleteEvent(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{deleteEvent?.publicationStatus === 'draft' ? 'Delete Draft Event' : deleteEvent?.status === 'cancelled' ? 'Permanently Delete Event' : 'Cancel Event'}</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteEvent?.publicationStatus === 'draft'
                ? <>Delete the draft <strong>{deleteEvent?.title}</strong>? This removes only this unpublished occurrence and leaves its parent schedule unchanged.</>
                : deleteEvent?.status === 'cancelled'
                  ? <>Permanently delete <strong>{deleteEvent?.title}</strong>? Event tickets and event reminders will be removed. Financial transactions will be preserved without the deleted event link. This cannot be undone.</>
                  : <>Cancel <strong>{deleteEvent?.title}</strong>? This keeps tickets, transactions, and history, but stops new bookings.</>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteEvent && deleteMutation.mutate(deleteEvent.id)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteEvent?.publicationStatus === 'draft' ? 'Delete Draft' : deleteEvent?.status === 'cancelled' ? 'Delete Permanently' : 'Cancel Event'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* View Dialog */}
      {certificateEvent && <EventCertificateDialog key={certificateEvent.id} event={certificateEvent} onClose={() => setCertificateEvent(null)} />}
      <Dialog open={!!viewEvent} onOpenChange={() => setViewEvent(null)}>
        <DialogContent className="max-w-sm sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-heading text-sm sm:text-base">{viewEvent?.title}</DialogTitle>
          </DialogHeader>
          {viewEvent && (
            <div className="space-y-4">
              {viewEvent.imageUrl && (
                <img src={getImageUrl(viewEvent.imageUrl)} alt={viewEvent.title} className="w-full rounded-md" />
              )}
              <div className="flex gap-2">
                <Badge variant={statusVariant(viewEvent.status)}>{viewEvent.status}</Badge>
                <Badge variant="outline" className="capitalize">{viewEvent.type}</Badge>
              </div>
              {viewEvent.description && (
                <p className="text-xs sm:text-sm text-muted-foreground">{viewEvent.description}</p>
              )}
              <div className="space-y-2 text-xs sm:text-sm">
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4" />
                  <span className="font-medium">Date:</span>
                  {new Date(viewEvent.date).toLocaleDateString()} – {new Date(viewEvent.endDate).toLocaleDateString()}
                </div>
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4" />
                  <span className="font-medium">Time:</span> {viewEvent.time}
                </div>
                <div className="flex items-center gap-2">
                  <MapPin className="h-4 w-4" />
                  <span className="font-medium">Location:</span> {viewEvent.location}
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-medium">Churches:</span> {eventAvailabilityLabel(viewEvent)}
                </div>
                {viewEvent.requiresTicket && (
                  <div className="flex items-center gap-2">
                    <Ticket className="h-4 w-4" />
                    <span className="font-medium">Ticket:</span>
                    {viewEvent.isFree ? 'Free' : `${viewEvent.currency} ${viewEvent.ticketPrice}`}
                    {viewEvent.totalTickets && ` • ${viewEvent.ticketsSold}/${viewEvent.totalTickets} sold`}
                  </div>
                )}
                {viewEvent.ticketSalesCutoff && (
                  <div className="text-xs text-muted-foreground">
                    Sales end: {new Date(viewEvent.ticketSalesCutoff).toLocaleString()}
                  </div>
                )}
                <OwnEventCertificate eventId={viewEvent.id} />
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Expand Image Dialog */}
      <Dialog open={!!expandImage} onOpenChange={() => setExpandImage(null)}>
        <DialogContent className="max-w-4xl">
          <img src={expandImage || ''} alt="Event" className="w-full" />
        </DialogContent>
      </Dialog>

      {/* Payment Confirmation Dialog */}
      <Dialog open={!!categoryBooking} onOpenChange={open => { if (!open && !categoryBookingPending) setCategoryBooking(null); }}>
        {categoryBooking && (() => {
          const { event, categoryId, quantity } = categoryBooking;
          const categories = (event.ticketCategories ?? []).filter(category => hasEventOnlinePaymentsFeature || category.priceMinor === 0);
          const selected = categories.find(category => category.id === categoryId && !category.archivedAt);
          return (
            <DialogContent>
              <DialogHeader><DialogTitle>Tickets for {event.title}</DialogTitle></DialogHeader>
              <form className="space-y-4" onSubmit={async submit => {
                submit.preventDefault();
                if (!selected || categoryBookingPending) return;
                setCategoryBookingPending(true);
                try {
                  if (selected.priceMinor === 0) await handleFreeTicket(event, selected.id);
                  else await handlePayment(event, selected.id, quantity);
                  setCategoryBooking(null);
                } finally { setCategoryBookingPending(false); }
              }}>
                <TicketCategoryPicker categories={categories} value={categoryId} currency={event.currency} disabled={categoryBookingPending} onChange={id => setCategoryBooking({ ...categoryBooking, categoryId: id, quantity: 1 })} />
                {!categories.length && <p className="text-sm text-muted-foreground">Ticket purchasing is unavailable for your account.</p>}
                {!!selected?.priceMinor && <div className="space-y-1">
                  <Label htmlFor="member-ticket-quantity">Quantity</Label>
                  <Input id="member-ticket-quantity" type="number" min={1} max={Math.min(50, selected.remaining ?? 50)} required value={quantity || ''} onChange={change => setCategoryBooking({ ...categoryBooking, quantity: Number(change.target.value) })} />
                </div>}
                <Button type="submit" disabled={!selected || selected.remaining === 0 || categoryBookingPending}> {categoryBookingPending ? 'Please wait…' : selected?.priceMinor ? 'Review payment' : 'Get ticket'}</Button>
              </form>
            </DialogContent>
          );
        })()}
      </Dialog>
      <AlertDialog open={!!paymentConfirm} onOpenChange={() => setPaymentConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm Payment</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <p>
                  You are about to purchase a ticket for{' '}
                  <strong>{paymentConfirm?.event.title}</strong>
                </p>
                {paymentConfirm?.details && (
                  <div className="bg-muted p-3 rounded-md space-y-1 text-sm">
                    <div className="flex justify-between">
                      <span>Ticket Price:</span>
                      <span className="font-medium">
                        {paymentConfirm.details.currency} {paymentConfirm.details.baseAmount?.toFixed(2)}
                      </span>
                    </div>
                    <div className="flex justify-between text-muted-foreground">
                      <span>Convenience Fee:</span>
                      <span>{paymentConfirm.details.currency} {paymentConfirm.details.convenienceFee?.toFixed(2)}</span>
                    </div>
                    {paymentConfirm.details.systemFeeAmount > 0 && (
                      <div className="flex justify-between text-muted-foreground">
                        <span>Tax:</span>
                        <span>{paymentConfirm.details.currency} {paymentConfirm.details.systemFeeAmount?.toFixed(2)}</span>
                      </div>
                    )}
                    <div className="flex justify-between font-semibold text-base pt-2 border-t">
                      <span>Total Amount:</span>
                      <span>{paymentConfirm.details.currency} {paymentConfirm.details.totalAmount?.toFixed(2)}</span>
                    </div>
                  </div>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={proceedToPayment}
              className="bg-accent text-accent-foreground hover:bg-accent/90"
            >
              Proceed to Payment
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {programEvent && <ProgramDialog open={!!programEvent} onOpenChange={open => { if (!open) setProgramEvent(null); }} target="events" targetId={programEvent.id} targetTitle={programEvent.title} startsAt={programEvent.date} canEdit={canManageProgram} canSend={canSendProgram} />}
      <ResourceBookingDialog open={!!bookingActivity} onOpenChange={open => { if (!open) setBookingActivity(null); }} activity={bookingActivity} />
    </div>
  );
}

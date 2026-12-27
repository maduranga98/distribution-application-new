import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { saveShopRequest } from '../../../src/data/rep/repWrite';
import { parseLkPhone } from '../../../src/lib/customers';
import { t } from '../../../src/lib/i18n';
import { Button } from '../../../src/ui/Button';
import { FormField } from '../../../src/ui/FormField';
import { Input } from '../../../src/ui/Input';
import { Select } from '../../../src/ui/Select';
import { useToast } from '../../../src/ui/toast-context';
import { useRep } from '../context';
import { Header } from '../ui/kit';

const schema = z.object({
  name: z.string().trim().min(1, 'repApp.required').max(120),
  ownerName: z.string().trim().max(120),
  phone: z
    .string()
    .trim()
    .refine((v) => v === '' || parseLkPhone(v) !== null, 'repApp.newShop.phoneInvalid'),
  address: z.string().trim().max(300),
  routeId: z.string(),
});

type Values = z.infer<typeof schema>;

export function NewShop() {
  const { rep, data } = useRep();
  const navigate = useNavigate();
  const toast = useToast();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: '',
      ownerName: '',
      phone: '',
      address: '',
      routeId: data.myRouteIds[0] ?? '',
    },
  });

  const submit = handleSubmit((values) => {
    saveShopRequest(rep, values);
    toast.show(t('repApp.newShop.saved'), { tone: 'success' });
    navigate('/shops', { replace: true });
  });

  return (
    <div>
      <Header title={t('repApp.newShop.title')} back />
      <p className="mb-4 text-sm text-neutral-500">{t('repApp.newShop.hint')}</p>
      <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
        <FormField
          label={t('repApp.newShop.name')}
          error={errors.name ? t('repApp.required') : undefined}
          required
        >
          <Input {...register('name')} />
        </FormField>
        <FormField label={t('repApp.newShop.owner')}>
          <Input {...register('ownerName')} />
        </FormField>
        <FormField
          label={t('repApp.newShop.phone')}
          error={errors.phone ? t('repApp.newShop.phoneInvalid') : undefined}
        >
          <Input type="tel" inputMode="tel" {...register('phone')} />
        </FormField>
        <FormField label={t('repApp.newShop.address')}>
          <Input {...register('address')} />
        </FormField>
        <FormField label={t('repApp.newShop.route')}>
          <Select
            placeholder="—"
            options={data.routes.map((r) => ({ value: r.id, label: r.name }))}
            {...register('routeId')}
          />
        </FormField>
        <Button type="submit" className="h-12">
          {t('common.confirm')}
        </Button>
      </form>
    </div>
  );
}

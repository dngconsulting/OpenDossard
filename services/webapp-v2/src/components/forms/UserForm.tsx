import { zodResolver } from '@hookform/resolvers/zod';
import { Camera, Info, Lock, UserCircle } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { FederationsMultiSelect } from '@/components/ui/federations-multi-select';
import {
  FieldGroup,
  FieldSet,
  StringField,
  Field,
  FieldLabel,
  FieldError,
  FieldDescription,
} from '@/components/ui/field';
import { Form } from '@/components/ui/form';
import { PhoneField } from '@/components/ui/phone-field';
import { phoneSchema, toPhoneDigits } from '@/components/ui/phone-schema';
import { RolesMultiSelect } from '@/components/ui/roles-multi-select';
import { useCreateUser, useUpdateUser } from '@/hooks/useUsers';
import { USER_FEDERATIONS, canHaveFederations, type UserType } from '@/types/users';
import { showSuccessToast } from '@/utils/error-handler/error-handler';

import { UserClubsSection } from './UserClubsSection';

const createFormSchema = (isCreating: boolean) =>
  z
    .object({
      email: z.string().email('Email invalide'),
      firstName: z.string().optional(),
      lastName: z.string().optional(),
      phone: phoneSchema,
      organisation: z.string().optional(),
      roles: z.string().min(1, 'Au moins un rôle est requis'),
      federations: z.array(z.enum(USER_FEDERATIONS)),
      password: isCreating
        ? z.string().min(8, 'Le mot de passe doit contenir au moins 8 caractères')
        : z.string().optional(),
      confirmPassword: isCreating ? z.string() : z.string().optional(),
    })
    .refine(
      data => {
        if (isCreating) {
          return data.password === data.confirmPassword;
        }
        return true;
      },
      {
        message: 'Les mots de passe ne correspondent pas',
        path: ['confirmPassword'],
      }
    );

type UserFormProps = {
  user?: UserType;
  isCreating: boolean;
  onSuccess: () => void;
  formId?: string;
  onPendingChange?: (isPending: boolean) => void;
};

function getInitials(firstName?: string, lastName?: string): string {
  const f = firstName?.charAt(0)?.toUpperCase() ?? '';
  const l = lastName?.charAt(0)?.toUpperCase() ?? '';
  return f + l || '?';
}

export const UserForm = ({ user, isCreating, onSuccess, formId, onPendingChange }: UserFormProps) => {
  const createUser = useCreateUser();
  const updateUser = useUpdateUser();

  const formSchema = createFormSchema(isCreating);
  type FormValues = z.infer<typeof formSchema>;

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      email: user?.email ?? '',
      firstName: user?.firstName ?? '',
      lastName: user?.lastName ?? '',
      phone: toPhoneDigits(user?.phone),
      organisation: user?.organisation ?? '',
      roles: user?.roles ?? 'ORGANISATEUR',
      federations: user?.federations ?? [],
      password: '',
      confirmPassword: '',
    },
  });

  const watchedFirstName = form.watch('firstName');
  const watchedLastName = form.watch('lastName');
  const watchedRoles = form.watch('roles');
  const isOrganisateur = watchedRoles?.split(',').includes('ORGANISATEUR') ?? false;
  const showFederations = canHaveFederations(watchedRoles ?? '');

  const onSubmit = async (data: FormValues) => {
    onPendingChange?.(true);
    // Champ masqué (super admin) : la liste repart à vide, comme côté API.
    const federations = canHaveFederations(data.roles) ? data.federations : [];
    try {
      if (isCreating) {
        await createUser.mutateAsync({
          email: data.email,
          firstName: data.firstName || null,
          lastName: data.lastName || null,
          phone: data.phone || null,
          organisation: data.organisation?.trim() || null,
          roles: data.roles,
          federations,
          password: data.password!,
        });
        showSuccessToast('Utilisateur créé avec succès');
      } else if (user) {
        await updateUser.mutateAsync({
          id: user.id,
          updates: {
            email: data.email,
            firstName: data.firstName,
            lastName: data.lastName,
            phone: data.phone || null,
            organisation: data.organisation?.trim() || null,
            roles: data.roles,
            federations,
          },
        });
        showSuccessToast('Utilisateur mis à jour avec succès');
      }
      onSuccess();
    } catch {
      // Error is handled by the global error handler
    } finally {
      onPendingChange?.(false);
    }
  };

  return (
    <Form {...form}>
      <form id={formId} onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
        {/* Profil */}
        <Card className="bg-slate-100 dark:bg-muted/50 border-slate-200 dark:border-muted">
          <CardHeader className="pb-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <UserCircle className="h-4 w-4 text-primary" />
              Profil
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col sm:flex-row gap-6 items-start">
              {/* Avatar */}
              <div className="flex flex-col items-center gap-2 pt-1">
                <div className="relative group cursor-pointer">
                  <Avatar className="h-20 w-20 text-lg">
                    <AvatarFallback className="bg-primary/10 text-primary font-semibold text-xl">
                      {getInitials(watchedFirstName, watchedLastName)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity">
                    <Camera className="h-5 w-5 text-white" />
                  </div>
                </div>
                <span className="text-xs text-muted-foreground">Photo</span>
              </div>

              {/* Champs */}
              <div className="flex-1 w-full">
                <FieldGroup>
                  <FieldSet>
                    <StringField
                      field="email"
                      form={form}
                      label="Email"
                      type="email"
                      autoComplete="email"
                      required
                    />
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <StringField field="lastName" form={form} label="Nom" autoComplete="family-name" />
                      <StringField field="firstName" form={form} label="Prénom" autoComplete="given-name" />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <PhoneField field="phone" form={form} autoComplete="off" />
                      <StringField
                        field="organisation"
                        form={form}
                        label="Organisation"
                        description="Club ou comité d'appartenance"
                        autoComplete="off"
                      />
                    </div>

                    <Field data-invalid={!!form.formState.errors.roles}>
                      <FieldLabel>
                        Rôles
                        <span className="text-destructive">*</span>
                      </FieldLabel>
                      <RolesMultiSelect
                        roles={form.watch('roles')}
                        onChange={value => form.setValue('roles', value, { shouldValidate: true })}
                      />
                      {form.formState.errors.roles && (
                        <FieldError errors={[form.formState.errors.roles]} />
                      )}
                    </Field>

                    {showFederations && (
                      <Field>
                        <FieldLabel>Fédérations</FieldLabel>
                        <FederationsMultiSelect
                          federations={form.watch('federations')}
                          onChange={value => form.setValue('federations', value, { shouldDirty: true })}
                        />
                        <FieldDescription>
                          Aucune fédération sélectionnée = accès à toutes les fédérations
                        </FieldDescription>
                      </Field>
                    )}
                  </FieldSet>
                </FieldGroup>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Hint à la création : on ne peut pas associer de clubs sans userId.
            Visible uniquement si l'organisateur est sélectionné, pour ne pas
            polluer la création d'un ADMIN. */}
        {isCreating && isOrganisateur && (
          <div className="flex items-start gap-2 rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-100">
            <Info className="h-4 w-4 mt-0.5 shrink-0" aria-hidden />
            <p>
              Les <strong>clubs gérés</strong> par cet organisateur seront à associer{' '}
              <strong>après la création</strong> : enregistre d&apos;abord ce nouvel utilisateur,
              puis rouvre sa fiche pour accéder à la section &laquo;&nbsp;Clubs gérés&nbsp;&raquo;.
            </p>
          </div>
        )}

        {/* Clubs gérés — visible uniquement en édition d'un ORGANISATEUR */}
        {!isCreating && user && isOrganisateur && <UserClubsSection userId={user.id} />}

        {/* Mot de passe (création uniquement) */}
        {isCreating && (
          <Card className="bg-slate-100 dark:bg-muted/50 border-slate-200 dark:border-muted">
            <CardHeader className="pb-0">
              <CardTitle className="flex items-center gap-2 text-base">
                <Lock className="h-4 w-4 text-primary" />
                Mot de passe
              </CardTitle>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <FieldSet>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <StringField
                      field="password"
                      form={form}
                      label="Mot de passe"
                      type="password"
                      autoComplete="new-password"
                      required
                      description="Minimum 8 caractères"
                    />
                    <StringField
                      field="confirmPassword"
                      form={form}
                      label="Confirmer le mot de passe"
                      type="password"
                      autoComplete="new-password"
                      required
                    />
                  </div>
                </FieldSet>
              </FieldGroup>
            </CardContent>
          </Card>
        )}

      </form>
    </Form>
  );
};

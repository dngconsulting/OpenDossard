import { zodResolver } from '@hookform/resolvers/zod';
import { Lock, UserCircle } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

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
import { toPhoneDigits } from '@/components/ui/phone-schema';
import { RolesMultiSelect } from '@/components/ui/roles-multi-select';
import { useCreateUser, useUpdateUser } from '@/hooks/useUsers';
import type { ClubType } from '@/types/clubs';
import { canHaveFederations, type UserType } from '@/types/users';
import { showSuccessToast, showWarningToast } from '@/utils/error-handler/error-handler';
import { useUserManagement } from '@/utils/user-management';

import { LockedEmail } from './new-account/LockedEmail';
import { useDelegationsDraft } from './useDelegationsDraft';
import { NewUserClubsField } from './user-clubs/NewUserClubsField';
import { useLostClubsConfirm } from './user-clubs/useLostClubsConfirm';
import { createUserFormSchema } from './user-form.schema';
import { UserClubsSection } from './UserClubsSection';
import { UserDelegationsSection } from './UserDelegationsSection';
import { ClubsAfterCreationNotice, ClubsOnlyNotice, PasswordChangeNotice } from './UserFormNotices';

import type { z } from 'zod';

type UserFormProps = {
  user?: UserType;
  isCreating: boolean;
  /**
   * Appelé après une création, avec le compte créé. Après une modification on
   * reste sur la fiche : l'enregistrement change ce que ses blocs affichent.
   */
  onCreated: (user: UserType) => void;
  formId?: string;
  onPendingChange?: (isPending: boolean) => void;
  /** Création par un délégué : adresse déjà vérifiée à l'étape précédente, non modifiable ici. */
  lockedEmail?: string;
  onChangeEmail?: () => void;
};

export const UserForm = ({
  user,
  isCreating,
  onCreated,
  formId,
  onPendingChange,
  lockedEmail,
  onChangeEmail,
}: UserFormProps) => {
  const createUser = useCreateUser();
  const updateUser = useUpdateUser();
  // Délégué : il ne crée que des Organisateurs, rattachés à ses clubs, et ne
  // touche ni aux rôles ni aux fédérations.
  const { isDelegate, scope } = useUserManagement();
  const [newClubs, setNewClubs] = useState<ClubType[]>([]);
  // Compte mixte : le délégué n'en gère que les rattachements.
  const clubsOnly = user?.management === 'clubs';
  const lostClubs = useLostClubsConfirm(isDelegate ? undefined : user?.id, user?.federations ?? []);

  // Délégations : saisies ici, enregistrées avec le compte (super admin seulement).
  const delegationsDraft = useDelegationsDraft(isDelegate ? undefined : user?.id);

  const formSchema = createUserFormSchema(isCreating);
  type FormValues = z.infer<typeof formSchema>;

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      email: user?.email ?? lockedEmail ?? '',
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
  const ownerName = [watchedFirstName, watchedLastName]
    .map(part => part?.trim())
    .filter(Boolean)
    .join(' ');
  const isOrganisateur = watchedRoles?.split(',').includes('ORGANISATEUR') ?? false;
  const showFederations = canHaveFederations(watchedRoles ?? '');

  const onSubmit = async (data: FormValues) => {
    if (isCreating && isDelegate && newClubs.length === 0) {
      return;
    }
    // Champ masqué (super admin) : la liste repart à vide, comme côté API.
    const federations = canHaveFederations(data.roles) ? data.federations : [];
    // Fédération retirée : ses clubs quittent le compte, après confirmation.
    if (!isCreating && !isDelegate && !(await lostClubs.confirm(federations))) {
      return;
    }
    onPendingChange?.(true);
    try {
      if (isCreating) {
        const created = await createUser.mutateAsync({
          email: data.email,
          firstName: data.firstName || null,
          lastName: data.lastName || null,
          phone: data.phone || null,
          organisation: data.organisation?.trim() || null,
          roles: isDelegate ? 'ORGANISATEUR' : data.roles,
          federations: isDelegate ? [] : federations,
          password: data.password!,
          ...(isDelegate ? { clubIds: newClubs.map(c => c.id) } : {}),
        });
        showSuccessToast('Utilisateur créé avec succès');
        onCreated(created);
      } else if (user) {
        await updateUser.mutateAsync({
          id: user.id,
          updates: {
            email: data.email,
            firstName: data.firstName,
            lastName: data.lastName,
            phone: data.phone || null,
            organisation: data.organisation?.trim() || null,
            // Réservés au super admin : un délégué ne les envoie pas.
            ...(isDelegate ? {} : { roles: data.roles, federations }),
          },
        });
        // Après le compte : l'API ne délègue qu'une fédération qu'il porte déjà.
        try {
          await delegationsDraft.save(federations);
        } catch {
          // La raison est déjà affichée par le gestionnaire global ; on précise l'état du compte.
          showWarningToast(
            "Le compte est enregistré, mais ses délégations n'ont pas pu l'être. Réessayez.",
          );
          return;
        }
        showSuccessToast('Utilisateur mis à jour avec succès');
      }
    } catch {
      // Error is handled by the global error handler
    } finally {
      onPendingChange?.(false);
    }
  };

  return (
    <Form {...form}>
      {lostClubs.dialog}
      {/* Marge basse : la recherche de clubs est le dernier bloc, sa liste et ses menus s'ouvrent vers le bas. */}
      <form id={formId} onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 pb-24">
        {clubsOnly && <ClubsOnlyNotice />}

        {/* Profil */}
        <Card className="bg-slate-100 dark:bg-muted/50 border-slate-200 dark:border-muted">
          <CardHeader className="pb-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <UserCircle className="h-4 w-4 text-primary" />
              Profil
            </CardTitle>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <FieldSet disabled={clubsOnly}>
                {lockedEmail ? (
                  <LockedEmail email={lockedEmail} onChange={onChangeEmail} />
                ) : (
                  <StringField
                    field="email"
                    form={form}
                    label="Email"
                    type="email"
                    autoComplete="email"
                    required
                  />
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <StringField
                    field="lastName"
                    form={form}
                    label="Nom"
                    autoComplete="family-name"
                  />
                  <StringField
                    field="firstName"
                    form={form}
                    label="Prénom"
                    autoComplete="given-name"
                  />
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

                {!isDelegate && (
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
                )}

                {!isDelegate && showFederations && (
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
          </CardContent>
        </Card>

        {/* Création par un super admin : les clubs s'associent après, depuis la fiche. */}
        {isCreating && isOrganisateur && !isDelegate && <ClubsAfterCreationNotice />}

        {/* Délégation — super admin, en édition d'un Organisateur ou d'un Admin */}
        {!isCreating && user && !isDelegate && showFederations && (
          <UserDelegationsSection
            federations={form.watch('federations')}
            delegations={delegationsDraft.delegations}
            onChange={delegationsDraft.setDelegations}
            isLoading={delegationsDraft.isLoading}
            loadFailed={delegationsDraft.loadFailed}
          />
        )}

        {/* Clubs gérés — visible uniquement en édition d'un ORGANISATEUR */}
        {!isCreating && user && isOrganisateur && (
          <UserClubsSection
            userId={user.id}
            ownerName={ownerName}
            scope={scope}
            federations={user.federations}
            draftFederations={showFederations ? form.watch('federations') : []}
            management={user.management}
            delegations={user.delegations}
          />
        )}

        {/* Clubs gérés à la création par un délégué : obligatoires, limités à son périmètre */}
        {isCreating && scope && (
          <NewUserClubsField
            clubs={newClubs}
            onChange={setNewClubs}
            scope={scope}
            ownerName={ownerName}
            showRequiredError={form.formState.submitCount > 0}
          />
        )}

        {/* Mot de passe (création uniquement) */}
        {isCreating && (
          <Card className="bg-slate-100 dark:bg-muted/50 border-slate-200 dark:border-muted">
            <CardHeader className="pb-0">
              <CardTitle className="flex items-center gap-2 text-base">
                <Lock className="h-4 w-4 text-primary" />
                Mot de passe
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {isDelegate && <PasswordChangeNotice />}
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

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle, Award, FileText, IdCard, Info, UserCircle } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';

import type { CreateLicenceDto } from '@/api/licences.api';
import { ClubAutocomplete } from '@/components/ClubAutocomplete';
import { LastModificationInfo } from '@/components/common/LastModificationInfo';
import { DuplicateLicenceDialog } from '@/components/licences/DuplicateLicenceDialog';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.tsx';
import {
  ComboboxField,
  Field,
  FieldDescription,
  FieldLabel,
  SelectField,
  StringField,
} from '@/components/ui/field.tsx';
import { Form } from '@/components/ui/form.tsx';
import { Textarea } from '@/components/ui/textarea.tsx';
import {
  FedeEnum,
  FEDERATION_OPTIONS,
  FIELD_HELPER_TEXTS,
  getCateaOptions,
  getCatevCXOptions,
  getCatevOptions,
  isNonLicencie,
} from '@/config/federations';
import { useDepartments } from '@/hooks/useDepartments.ts';
import { useCreateLicence, useUpdateLicence } from '@/hooks/useLicences';
import type { LicenceType } from '@/types/licences.ts';
import { showErrorToast, showSuccessToast } from '@/utils/error-handler/error-handler';
import { ApiError } from '@/utils/error-handler/error-types';
import { computeAgeCategory } from '@/utils/licence.ts';

type Props = {
  updatingLicence?: LicenceType;
  onSuccess?: () => void;
  onFormValuesChange?: (values: { name: string; firstName: string }) => void;
  formId?: string;
  onPendingChange?: (isPending: boolean) => void;
};

const currentYear = new Date().getFullYear();

type DuplicateErrorData = { code: string; existing: LicenceType };

function isDuplicateError(
  err: unknown,
): err is ApiError & { data: DuplicateErrorData } {
  if (!(err instanceof ApiError) || err.status !== 409) {
    return false;
  }
  const data = err.data as Partial<DuplicateErrorData> | undefined;
  return data?.code === 'LICENCE_DUPLICATE' && !!data?.existing;
}

const formSchema = z.object({
  licenceNumber: z.string().optional(),
  name: z.string().min(1, 'Le nom est requis'),
  firstName: z.string().min(1, 'Le prénom est requis'),
  club: z.string().optional(),
  gender: z.enum(['H', 'F'], { message: 'Le genre est requis' }),
  dept: z.string().optional(),
  birthYear: z.string(),
  catea: z.string().optional(),
  catev: z.string().optional(),
  catevCX: z.string().optional(),
  fede: z.string().optional(),
  saison: z.string().optional(),
  comment: z.string().optional(),
}).superRefine((data, ctx) => {
  // L'e-licence UFOLEP ne fournit pas l'année de naissance : elle est
  // facultative pour cette fédération, obligatoire pour les autres.
  if (!data.birthYear && data.fede === FedeEnum.UFOLEP) {
    return;
  }
  if (data.birthYear.length < 4) {
    ctx.addIssue({ code: 'custom', path: ['birthYear'], message: "L'année de naissance est requise" });
    return;
  }
  const age = currentYear - parseInt(data.birthYear, 10);
  // 3 ans = plus jeune catégorie (Puceron).
  if (!(age >= 3 && age <= 130)) {
    ctx.addIssue({
      code: 'custom',
      path: ['birthYear'],
      message: `L'année doit être entre ${currentYear - 130} et ${currentYear - 3}`,
    });
  }
});

type FormValues = z.infer<typeof formSchema>;

export const LicencesForm = ({ updatingLicence, onSuccess, onFormValuesChange, formId, onPendingChange }: Props) => {
  const navigate = useNavigate();
  const { data: departments, isLoading: isLoadingDepartments } = useDepartments();
  const createLicence = useCreateLicence();
  const updateLicence = useUpdateLicence();

  const isEditing = !!updatingLicence?.id;

  const [duplicateDialog, setDuplicateDialog] = useState<{
    open: boolean;
    existing: LicenceType | null;
    pendingData: CreateLicenceDto | null;
  }>({ open: false, existing: null, pendingData: null });

  const licenceForm = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      licenceNumber: updatingLicence?.licenceNumber ?? '',
      name: updatingLicence?.name ?? '',
      firstName: updatingLicence?.firstName ?? '',
      club: updatingLicence?.club ?? '',
      gender: (updatingLicence?.gender as 'H' | 'F') ?? undefined,
      dept: updatingLicence?.dept ?? '',
      birthYear: updatingLicence?.birthYear ?? '',
      catea: updatingLicence?.catea ?? '',
      catev: updatingLicence?.catev ?? '',
      catevCX: updatingLicence?.catevCX ?? '',
      fede: updatingLicence?.fede ?? '',
      saison: updatingLicence?.saison ?? currentYear.toString(),
      comment: updatingLicence?.comment ?? '',
    },
  });

  const fede = licenceForm.watch('fede');
  const gender = licenceForm.watch('gender');
  const birthYear = licenceForm.watch('birthYear');
  const saison = licenceForm.watch('saison');
  const selectedDepartment = licenceForm.watch('dept');
  const watchedName = licenceForm.watch('name');
  const watchedFirstName = licenceForm.watch('firstName');

  // Notify parent of form values changes
  useEffect(() => {
    onFormValuesChange?.({ name: watchedName, firstName: watchedFirstName });
  }, [watchedName, watchedFirstName, onFormValuesChange]);

  // Conditional display flags (v1 rules)
  const hasFede = !!fede;
  const isNL = isNonLicencie(fede);
  const showLicenceNumber = hasFede && !isNL; // Numéro de licence (pas de n° pour un NL)
  const showSaison = hasFede; // Saison : visible aussi pour les NL (mais non obligatoire)
  const showCategorySection = hasFede; // Categories section
  const showDeptAndClub = hasFede; // Department (and Club if not NL)

  const departmentOptions = useMemo(
    () =>
      departments?.map(dept => ({ value: dept.code, label: `${dept.code} - ${dept.name}` })) ?? [],
    [departments]
  );

  // Options de catégories basées sur la fédération et le genre
  const cateaOptions = useMemo(() => {
    if (!fede || !gender) {return [];}
    return getCateaOptions(fede, gender);
  }, [fede, gender]);

  const catevOptions = useMemo(() => {
    if (!fede) {return [];}
    return getCatevOptions(fede, 'ROUTE');
  }, [fede]);

  const catevCXOptions = useMemo(() => {
    if (!fede) {return [];}
    return getCatevCXOptions(fede);
  }, [fede]);

  // Helper text dynamique pour le prénom selon la fédération
  const firstNameHelperText = useMemo(() => {
    if (fede === 'FSGT') {return FIELD_HELPER_TEXTS.firstName.FSGT;}
    return FIELD_HELPER_TEXTS.firstName.default;
  }, [fede]);

  // Helper text dynamique pour le club selon la fédération
  const clubHelperText = useMemo(() => {
    if (fede === 'UFOLEP' || fede === 'FFC') {return FIELD_HELPER_TEXTS.club.UFOLEP;}
    return FIELD_HELPER_TEXTS.club.default;
  }, [fede]);

  // Reset club quand le département change
  const previousDeptRef = useRef(selectedDepartment);
  useEffect(() => {
    if (previousDeptRef.current !== selectedDepartment && previousDeptRef.current !== undefined) {
      licenceForm.setValue('club', '');
    }
    previousDeptRef.current = selectedDepartment;
  }, [selectedDepartment, licenceForm]);

  // Reset catev, catevCX, dept, club quand la fédération change
  const previousFedeRef = useRef(fede);
  useEffect(() => {
    if (previousFedeRef.current !== fede && previousFedeRef.current !== undefined) {
      licenceForm.setValue('catev', '');
      licenceForm.setValue('catevCX', '');
      licenceForm.setValue('dept', '');
      licenceForm.setValue('club', '');
    }
    previousFedeRef.current = fede;
  }, [fede, licenceForm]);

  // Reset catea, catev, catevCX quand le genre change
  const previousGenderRef = useRef(gender);
  useEffect(() => {
    if (previousGenderRef.current !== gender && previousGenderRef.current !== undefined) {
      licenceForm.setValue('catea', '');
      licenceForm.setValue('catev', '');
      licenceForm.setValue('catevCX', '');
    }
    previousGenderRef.current = gender;
  }, [gender, licenceForm]);

  // Auto-calcul de la catégorie d'âge
  useEffect(() => {
    // UFOLEP : la catégorie d'âge est celle de la fédération. On ne la calcule
    // que si elle est vide (nouvelle licence), jamais par-dessus.
    if (fede === FedeEnum.UFOLEP && licenceForm.getValues('catea')) {
      return;
    }
    if (gender && birthYear && birthYear.length === 4 && saison) {
      const newCatea = computeAgeCategory(gender, parseInt(birthYear, 10), saison, fede);
      licenceForm.setValue('catea', newCatea);
    }
  }, [gender, birthYear, saison, fede, licenceForm]);

  const doCreate = async (licenceData: CreateLicenceDto, force: boolean) => {
    onPendingChange?.(true);
    try {
      await createLicence.mutateAsync({ data: licenceData, force });
      showSuccessToast('Licence créée', `${licenceData.firstName} ${licenceData.name}`);
      setDuplicateDialog({ open: false, existing: null, pendingData: null });
      onSuccess?.();
      if (!onSuccess) {
        navigate('/licences');
      }
    } catch (error) {
      if (isDuplicateError(error)) {
        setDuplicateDialog({
          open: true,
          existing: error.data.existing,
          pendingData: licenceData,
        });
        return;
      }
      const message = error instanceof Error ? error.message : 'Erreur inconnue';
      showErrorToast("Erreur lors de l'enregistrement", message);
    } finally {
      onPendingChange?.(false);
    }
  };

  const onSubmit = async (data: FormValues) => {
    // Validation supplémentaire selon les règles v1
    if (!data.fede) {
      showErrorToast('Validation', 'La fédération est requise');
      return;
    }
    if (!data.dept) {
      showErrorToast('Validation', 'Le département est requis');
      return;
    }
    if (!data.catea) {
      showErrorToast('Validation', "La catégorie d'âge est requise");
      return;
    }
    // La catégorie de valeur n'a pas de sens pour un NL → non obligatoire.
    if (!isNonLicencie(data.fede) && !data.catev) {
      showErrorToast('Validation', 'La catégorie de valeur est requise');
      return;
    }
    if (!isNonLicencie(data.fede)) {
      if (!data.saison || data.saison.length !== 4) {
        showErrorToast('Validation', 'La saison est requise (format YYYY)');
        return;
      }
      if (!data.club) {
        showErrorToast('Validation', 'Le club est requis');
        return;
      }
    }

    const licenceData: CreateLicenceDto = {
      name: data.name,
      firstName: data.firstName,
      licenceNumber: data.licenceNumber || undefined,
      gender: data.gender,
      birthYear: data.birthYear || undefined,
      dept: data.dept,
      fede: data.fede,
      club: data.club || undefined,
      catea: data.catea,
      catev: isNonLicencie(data.fede) ? undefined : data.catev || undefined,
      catevCX: isNonLicencie(data.fede) ? undefined : data.catevCX || undefined,
      saison: data.saison || undefined,
      comment: data.comment ?? undefined,
    };

    if (isEditing && updatingLicence) {
      onPendingChange?.(true);
      try {
        await updateLicence.mutateAsync({
          id: updatingLicence.id,
          updates: licenceData,
        });
        showSuccessToast('Licence mise à jour', `${data.firstName} ${data.name}`);
        onSuccess?.();
        if (!onSuccess) {
          navigate('/licences');
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Erreur inconnue';
        showErrorToast("Erreur lors de l'enregistrement", message);
      } finally {
        onPendingChange?.(false);
      }
      return;
    }

    await doCreate(licenceData, false);
  };

  return (
    <>
      {duplicateDialog.existing && (
        <DuplicateLicenceDialog
          open={duplicateDialog.open}
          onOpenChange={open =>
            setDuplicateDialog(prev => ({ ...prev, open }))
          }
          existingLicence={duplicateDialog.existing}
          isLoading={createLicence.isPending}
          onConfirm={() => {
            if (duplicateDialog.pendingData) {
              void doCreate(duplicateDialog.pendingData, true);
            }
          }}
        />
      )}
    <Form {...licenceForm}>
      <form id={formId} onSubmit={licenceForm.handleSubmit(onSubmit)} className="space-y-6">
        {fede === 'FSGT' && (
          <div className="w-full flex items-center gap-2 p-2 bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded text-sm text-amber-800 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 flex-shrink-0" />
            <span>
              Attention, certains comités FSGT utilisent l'import de licence via la plateforme elicence d'Exalto,
              vos modifications pourraient être écrasées.
            </span>
          </div>
        )}
        {/* 1) Capsule Fédération - toujours visible en premier */}
        <Card className="bg-slate-100 dark:bg-muted/50 border-slate-200 dark:border-muted">
          <CardHeader className="pb-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <IdCard className="h-4 w-4 text-primary" />
              Fédération
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
              <SelectField
                form={licenceForm}
                field="fede"
                label="Fédération"
                options={FEDERATION_OPTIONS}
                required
              />
              {/* Numéro de licence - masqué pour un NL (pas de n° de licence) */}
              {showLicenceNumber && (
                <StringField
                  field="licenceNumber"
                  form={licenceForm}
                  label="Numéro de licence"
                  required
                />
              )}
              {/* Saison - visible dès qu'une fédé est choisie, NL inclus.
                  Obligatoire sauf pour les NL. */}
              {showSaison && (
                <StringField
                  field="saison"
                  form={licenceForm}
                  label="Saison"
                  description={FIELD_HELPER_TEXTS.saison}
                  required={!isNL}
                />
              )}
            </div>
          </CardContent>
        </Card>

        {/* 2) Capsule Identité - toujours visible */}
        <Card className="bg-slate-100 dark:bg-muted/50 border-slate-200 dark:border-muted">
          <CardHeader className="pb-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <UserCircle className="h-4 w-4 text-primary" />
              Identité
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              <StringField
                field="name"
                form={licenceForm}
                label="Nom"
                description={FIELD_HELPER_TEXTS.name}
                required
              />
              <StringField
                field="firstName"
                form={licenceForm}
                label="Prénom"
                description={firstNameHelperText}
                required
              />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              <SelectField
                form={licenceForm}
                field="gender"
                label="Genre"
                options={[
                  { value: 'H', label: 'Masculin' },
                  { value: 'F', label: 'Dames' },
                ]}
                required
              />
              <StringField
                field="birthYear"
                form={licenceForm}
                label="Année de naissance"
                description={FIELD_HELPER_TEXTS.birthYear}
                required={fede !== FedeEnum.UFOLEP}
              />
            </div>
          </CardContent>
        </Card>

        {/* 4) Capsule Catégories - visible uniquement si fédération sélectionnée */}
        {showCategorySection && (
          <Card className="bg-slate-100 dark:bg-muted/50 border-slate-200 dark:border-muted">
            <CardHeader className="pb-0">
              <CardTitle className="flex items-center gap-2 text-base">
                <Award className="h-4 w-4 text-primary" />
                Catégories
              </CardTitle>
            </CardHeader>
            <CardContent>
              {!gender || (!birthYear && fede !== FedeEnum.UFOLEP) ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
                  <Info className="h-4 w-4" />
                  {FIELD_HELPER_TEXTS.catea}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                  <SelectField
                    form={licenceForm}
                    field="catea"
                    label="Catégorie d'âge"
                    options={cateaOptions}
                    required
                  />
                  {/* Catégories réglementées par une fédé : sans objet pour un NL */}
                  <SelectField
                    form={licenceForm}
                    field="catev"
                    label="Catégorie de valeur"
                    options={catevOptions}
                    required={!isNL}
                    disabled={isNL}
                  />
                  <SelectField
                    form={licenceForm}
                    field="catevCX"
                    label="Catégorie CX"
                    options={catevCXOptions}
                    disabled={isNL}
                  />
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* 5) Capsule Autres informations */}
        <Card className="bg-slate-100 dark:bg-muted/50 border-slate-200 dark:border-muted">
          <CardHeader className="pb-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <FileText className="h-4 w-4 text-primary" />
              Autres informations
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Département, Club - visible si fédération sélectionnée */}
            {showDeptAndClub && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                <ComboboxField
                  form={licenceForm}
                  field="dept"
                  label="Département"
                  options={departmentOptions}
                  isLoading={isLoadingDepartments}
                  description={FIELD_HELPER_TEXTS.dept}
                  required
                />
                {/* Club - visible si dept && fede && fede !== NL */}
                {selectedDepartment && !isNL && (
                  <Controller
                    control={licenceForm.control}
                    name="club"
                    render={({ field, fieldState }) => (
                      <ClubAutocomplete
                        value={null}
                        onChange={(_clubId, clubName) => field.onChange(clubName)}
                        fede={fede}
                        department={selectedDepartment}
                        disabled={!fede || !selectedDepartment}
                        error={fieldState.error?.message}
                        description={clubHelperText}
                        required
                        selectedName={field.value}
                      />
                    )}
                  />
                )}
              </div>
            )}

            {/* Commentaire */}
            <Field>
              <FieldLabel htmlFor="comment">Commentaires</FieldLabel>
              <Textarea
                id="comment"
                placeholder="Ajouter des commentaires additionnels"
                className="resize-none min-h-[100px] bg-background"
                {...licenceForm.register('comment')}
              />
              <FieldDescription>Informations complémentaires sur le licencié</FieldDescription>
            </Field>
          </CardContent>
        </Card>

        {/* Informations de dernière modification - mode édition uniquement */}
        <LastModificationInfo
          author={updatingLicence?.author}
          lastChanged={updatingLicence?.lastChanged}
        />

      </form>
    </Form>
    </>
  );
};

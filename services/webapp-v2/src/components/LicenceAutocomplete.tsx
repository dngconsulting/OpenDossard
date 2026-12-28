import { Loader2, User, MapPin, Calendar, CreditCard, MessageCircle, X } from 'lucide-react';
import { useState, useEffect } from 'react';

import { PaymentSummaryBadge } from '@/components/common/PaymentSummaryBadge';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { CompetitionType } from '@/config/federations';
import { useSearchLicences } from '@/hooks/useSearchLicences';
import { cn } from '@/lib/utils';
import type { LicenceType } from '@/types/licences';
import { getLicenceCatev, isSaisonUpToDate } from '@/utils/licence';

type LicenceAutocompleteProps = {
  value: LicenceType | null;
  onChange: (licence: LicenceType | null) => void;
  competitionFede?: string;
  /** Détermine la catégorie de valeur affichée : CX sur un cyclo-cross, route sinon. */
  competitionType?: CompetitionType;
  /**
   * Quand fourni, le backend joint le statut du paiement HelloAsso de chaque
   * licence renvoyée (subquery SQL, pas d'appel HTTP séparé). Le consommateur
   * peut alors lire `licence.helloAssoPayment` sur la sélection.
   */
  competitionId?: number;
  disabled?: boolean;
  error?: string;
  required?: boolean;
  hideLabel?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
};

/**
 * Calcule si la saison du licencié est valide (année en cours ou future)
 */
function getSaisonStatus(saison: string | undefined): 'valid' | 'expired' {
  return isSaisonUpToDate(saison) ? 'valid' : 'expired';
}

/**
 * Avatar avec initiales
 */
function Avatar({ name, firstName, gender }: { name: string; firstName: string; gender?: string }) {
  const initials = `${firstName?.[0] || ''}${name?.[0] || ''}`.toUpperCase();
  return (
    <div
      className={cn(
        'flex-shrink-0 w-10 h-10 rounded-full flex items-center justify-center text-sm font-semibold text-white',
        gender === 'F' ? 'bg-pink-500' : 'bg-blue-500'
      )}
    >
      {initials || <User className="h-5 w-5" />}
    </div>
  );
}

/**
 * Élément de licence dans la liste déroulante - Design moderne
 */
function LicenceItem({
  licence,
  competitionFede,
  competitionType,
  onClick,
}: {
  licence: LicenceType;
  competitionFede?: string;
  competitionType?: CompetitionType;
  onClick: () => void;
}) {
  const isSameFede = competitionFede && licence.fede === competitionFede;
  const saisonStatus = getSaisonStatus(licence.saison);

  return (
    <button
      type="button"
      className="w-full text-left p-3 hover:bg-muted/80 rounded-lg cursor-pointer transition-colors group"
      onClick={onClick}
    >
      <div className="flex gap-3">
        {/* Avatar */}
        <Avatar name={licence.name} firstName={licence.firstName} gender={licence.gender} />

        {/* Contenu principal */}
        <div className="flex-1 min-w-0">
          {/* Ligne 1: Nom + badges */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-semibold text-foreground truncate">
              {licence.name} {licence.firstName}
            </span>
            <Badge
              className={cn(
                'text-[10px] px-1.5 py-0',
                saisonStatus === 'valid'
                  ? 'bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300'
                  : 'bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300'
              )}
            >
              {licence.saison || 'N/A'}
            </Badge>
          </div>

          {/* Ligne 2: Club */}
          <div className="text-sm text-muted-foreground truncate mt-0.5">
            {licence.club || 'Sans club'}
          </div>

          {/* Ligne 3: Infos compactes (wrap sur écran étroit) */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-xs text-muted-foreground">
            <Badge
              variant={isSameFede ? 'default' : 'outline'}
              className={cn(
                'font-medium',
                isSameFede && 'bg-primary/10 text-primary border-primary/20'
              )}
            >
              {[getLicenceCatev(licence, competitionType), licence.catea, licence.fede].filter(Boolean).join(' · ')}
            </Badge>
            <span className="flex items-center gap-1">
              <Calendar className="h-3 w-3" />
              {licence.birthYear}
            </span>
            <span className="flex items-center gap-1">
              <MapPin className="h-3 w-3" />
              {licence.dept || '—'}
            </span>
            <span className="flex items-center gap-1 text-muted-foreground/70">
              <CreditCard className="h-3 w-3" />
              {licence.licenceNumber || 'N/A'}
              {licence.comment && (
                <Tooltip delayDuration={0}>
                  <TooltipTrigger asChild>
                    <span className="cursor-help">
                      <MessageCircle className="h-3 w-3 text-amber-500 fill-amber-500" />
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p className="max-w-md text-2xl leading-tight">{licence.comment}</p>
                  </TooltipContent>
                </Tooltip>
              )}
            </span>
          </div>

          {/* Ligne 4: Paiement HelloAsso (uniquement si transaction existe) */}
          {licence.helloAssoPayment && (
            <div className="mt-1.5">
              <PaymentSummaryBadge payment={licence.helloAssoPayment} compact />
            </div>
          )}
        </div>
      </div>
    </button>
  );
}

export function LicenceAutocomplete({
  value,
  onChange,
  competitionFede,
  competitionType,
  competitionId,
  disabled = false,
  error,
  required,
  hideLabel = false,
  inputRef,
}: LicenceAutocompleteProps) {
  const [open, setOpen] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const { searchTerm, setSearchTerm, licences, isLoading, isSearching } =
    useSearchLicences(competitionId);

  // Sync input value with selected licence display
  useEffect(() => {
    if (value) {
      setInputValue(`${value.name} ${value.firstName} - ${value.club || 'Sans club'}`);
    } else {
      setInputValue('');
      setSearchTerm('');
    }
  }, [value]);

  const handleSelect = (licence: LicenceType) => {
    onChange(licence);
    setInputValue(`${licence.name} ${licence.firstName} - ${licence.club || 'Sans club'}`);
    setOpen(false);
    setSearchTerm('');
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let newValue = e.target.value;
    // If a licence was selected, clear everything and start fresh with the new keystroke
    if (value) {
      onChange(null);
      const lastChar = newValue.slice(-1);
      newValue = lastChar;
    }
    setInputValue(newValue);
    setSearchTerm(newValue);
    if (newValue.length >= 2) {
      setOpen(true);
    } else {
      setOpen(false);
    }
  };

  const handleFocus = () => {
    if (inputValue.length >= 2 && !value) {
      setOpen(true);
    }
  };

  const handleBlur = () => {
    // Delay closing to allow click on results
    setTimeout(() => setOpen(false), 200);
  };

  return (
    <div className={cn(!hideLabel && 'space-y-2')}>
      {!hideLabel && (
        <Label>
          Saisir coureur
          {required && <span className="text-destructive ml-1">*</span>}
        </Label>
      )}
      <div className="relative">
        <Input
          ref={inputRef}
          placeholder="Rechercher par nom, prénom ou numéro de licence..."
          value={inputValue}
          onChange={handleInputChange}
          onFocus={handleFocus}
          onBlur={handleBlur}
          disabled={disabled}
          className={cn('pr-9', error && 'border-destructive')}
        />
        {inputValue && !disabled && (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => {
              setInputValue('');
              setSearchTerm('');
              setOpen(false);
              onChange(null);
            }}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        )}
        {!inputValue && (isLoading || isSearching) && (
          <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-muted-foreground" />
        )}
        {open && searchTerm.length >= 2 && (
          <div
            className="absolute top-full left-0 right-0 mt-1 z-50 bg-popover border border-border/50 rounded-md shadow-lg"
            onMouseDown={e => e.preventDefault()}
          >
            <div
              className="max-h-[400px] overflow-y-auto overscroll-contain"
              onWheel={e => e.stopPropagation()}
            >
              {licences.length > 0 ? (
                <div className="py-2">
                  {licences.map((licence, index) => (
                    <div key={licence.id}>
                      {index > 0 && <div className="mx-3 border-t border-border/50" />}
                      <LicenceItem
                        licence={licence}
                        competitionFede={competitionFede}
                        competitionType={competitionType}
                        onClick={() => handleSelect(licence)}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-8 px-4 text-sm text-muted-foreground text-center">
                  <User className="h-8 w-8 mx-auto mb-2 opacity-30" />
                  Aucun licencié trouvé pour "{searchTerm}"
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

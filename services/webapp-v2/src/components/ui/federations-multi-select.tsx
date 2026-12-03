import { ChevronDown } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { USER_FEDERATIONS, type UserFederation } from '@/types/users';

type FederationsMultiSelectProps = {
  federations: UserFederation[];
  onChange: (federations: UserFederation[]) => void;
};

/**
 * Fédérations de rattachement d'un user. Aucune case cochée = aucune
 * restriction, d'où le libellé « Toutes ».
 */
export function FederationsMultiSelect({ federations, onChange }: FederationsMultiSelectProps) {
  // Ordre d'affichage fixe, quel que soit l'ordre des clics.
  const handleToggle = (federation: UserFederation, checked: boolean) =>
    onChange(
      USER_FEDERATIONS.filter(f => (f === federation ? checked : federations.includes(f))),
    );

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="h-8 min-w-[140px] justify-between px-3 font-normal"
        >
          <span className="truncate text-left">
            {federations.length > 0 ? federations.join(', ') : 'Toutes'}
          </span>
          <ChevronDown className="h-4 w-4 opacity-50 shrink-0 ml-2" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-48 p-2" align="start">
        <div className="flex flex-col gap-1">
          {USER_FEDERATIONS.map(federation => (
            <label
              key={federation}
              className="flex items-center gap-2 cursor-pointer hover:bg-muted/50 rounded px-2 py-1.5"
            >
              <Checkbox
                checked={federations.includes(federation)}
                onCheckedChange={checked => handleToggle(federation, !!checked)}
              />
              <span className="text-sm">{federation}</span>
            </label>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

import { FileSpreadsheet, FileText, Loader2, MoreHorizontal, Plus, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import type { ImportResult } from '@/api/licences.api';
import { LicencesDataTable } from '@/components/data/LicencesTable.tsx';
import Layout from '@/components/layout/Layout.tsx';
import { ImportResultDialog } from '@/components/licences/ImportResultDialog';
import { UfolepImportDialog } from '@/components/licences/UfolepImportDialog';
import { Button } from '@/components/ui/button.tsx';
import { DebouncedSearchInput } from '@/components/ui/debounced-search-input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useExportLicencesCSV } from '@/hooks/useExportLicencesCSV';
import { useExportLicencesPDF } from '@/hooks/useExportLicencesPDF';
import { useDeleteLicence, useImportFsgt, useLicences } from '@/hooks/useLicences';
import useUserStore from '@/store/UserStore';
import type { LicenceType } from '@/types/licences.ts';
import { downloadCsv } from '@/utils/download';

export default function LicencesPage() {
  const navigate = useNavigate();
  const [deleteLicence, setDeleteLicence] = useState<LicenceType | undefined>(undefined);
  const { data, params, setSearch } = useLicences();
  const [searchInput, setSearchInput] = useState(params.search ?? '');

  // Sync input si le param URL change (ex: navigation arrière)
  useEffect(() => {
    setSearchInput(params.search ?? '');
  }, [params.search]);

  const totalLicences = data?.meta?.total ?? 0;
  const { exportPDF, isExporting: isExportingPDF } = useExportLicencesPDF(params, totalLicences);
  const { exportCSV, isExporting: isExportingCSV } = useExportLicencesCSV(params, totalLicences);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Les imports sont réservés aux admins ; un admin rattaché à des fédérations
  // n'importe que pour celles-ci (liste vide = aucune restriction).
  const isAdmin = useUserStore(state => state.user?.roles?.includes('ADMIN') ?? false);
  const federations = useUserStore(state => state.user?.federations);
  const canImport = (fede: string) =>
    isAdmin && (!federations || federations.length === 0 || federations.includes(fede));
  const canImportFsgt = canImport('FSGT');
  const canImportUfolep = canImport('UFOLEP');
  const importMutation = useImportFsgt();
  const deleteMutation = useDeleteLicence();
  // Dernier import terminé : son résultat et le nom du rapport CSV téléchargé.
  const [importDone, setImportDone] = useState<{
    label: string;
    filename: string;
    result: ImportResult;
  } | null>(null);

  // Le rapport est téléchargé d'office : il n'est pas conservé côté serveur.
  const showImportResult = (label: string, slug: string, result: ImportResult) => {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
    const filename = `${slug}-${stamp}.csv`;
    downloadCsv(result.report, filename);
    setImportDone({ label, filename, result });
  };
  const [ufolepImportOpen, setUfolepImportOpen] = useState(false);

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {return;}
    try {
      const result = await importMutation.mutateAsync(file);
      showImportResult('Import FSGT', 'import-fsgt', result);
    } catch {
      // error handled by mutation/error-handler
    }
    e.target.value = '';
  };

  const DeleteLicence = () => (
    <Dialog
      open={!!deleteLicence}
      onOpenChange={(open: boolean) => !open && setDeleteLicence(undefined)}
    >
      <DialogContent className="sm:max-w-[400px]">
        <DialogHeader>
          <DialogTitle>Suppression de licence</DialogTitle>
          <DialogDescription>
            Voulez-vous supprimer la licence {deleteLicence?.licenceNumber} de manière définitive ?
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => setDeleteLicence(undefined)}>Annuler</Button>
          <Button
            variant="destructive"
            disabled={deleteMutation.isPending}
            onClick={async () => {
              if (!deleteLicence) {return;}
              try {
                await deleteMutation.mutateAsync(deleteLicence.id);
              } catch {
                // error handled by global MutationCache.onError
              }
              setDeleteLicence(undefined);
            }}
          >
            {deleteMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Supprimer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  const toolbarLeft = (
    <span className="text-sm text-muted-foreground">
      Nombre de licences : <strong className="text-foreground">{totalLicences}</strong>
    </span>
  );

  const toolbar = (
    <>
      <Button variant="success" onClick={() => navigate('/licence/new')}>
        <Plus /> Ajouter une licence
      </Button>
      <DeleteLicence />
      {/* Desktop: boutons visibles */}
      <Button
        variant="action"
        className="hidden md:flex"
        onClick={exportPDF}
        disabled={isExportingPDF}
      >
        {isExportingPDF ? <Loader2 className="animate-spin" /> : <FileText />}
        Export PDF
      </Button>
      <Button
        variant="action"
        className="hidden md:flex"
        onClick={exportCSV}
        disabled={isExportingCSV}
      >
        {isExportingCSV ? <Loader2 className="animate-spin" /> : <FileSpreadsheet />}
        Export CSV
      </Button>
      {canImportFsgt && (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="action"
                className="hidden md:flex"
                onClick={() => fileInputRef.current?.click()}
                disabled={importMutation.isPending}
              >
                {importMutation.isPending ? <Loader2 className="animate-spin" /> : <Upload />}
                Import FSGT
              </Button>
            </TooltipTrigger>
            <TooltipContent>Importer un fichier fourni par Exalto E-licences</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )}
      {canImportUfolep && (
        <Button
          variant="action"
          className="hidden md:flex"
          onClick={() => setUfolepImportOpen(true)}
        >
          <Upload />
          Import UFOLEP
        </Button>
      )}
      {/* Mobile: menu déroulant */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild className="md:hidden">
          <Button variant="action" size="icon">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={exportPDF} disabled={isExportingPDF}>
            {isExportingPDF ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <FileText className="mr-2 h-4 w-4" />
            )}
            Export PDF
          </DropdownMenuItem>
          <DropdownMenuItem onClick={exportCSV} disabled={isExportingCSV}>
            {isExportingCSV ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <FileSpreadsheet className="mr-2 h-4 w-4" />
            )}
            Export CSV
          </DropdownMenuItem>
          {canImportFsgt && (
            <DropdownMenuItem
              onClick={() => fileInputRef.current?.click()}
              disabled={importMutation.isPending}
            >
              {importMutation.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Upload className="mr-2 h-4 w-4" />
              )}
              Import FSGT
            </DropdownMenuItem>
          )}
          {canImportUfolep && (
            <DropdownMenuItem onClick={() => setUfolepImportOpen(true)}>
              <Upload className="mr-2 h-4 w-4" />
              Import UFOLEP
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );

  return (
    <Layout title="Licences" toolbar={toolbar} toolbarLeft={toolbarLeft}>
      <DebouncedSearchInput
        value={searchInput}
        onValueChange={setSearchInput}
        onSearch={setSearch}
        placeholder="Rechercher nom, prénom ou n° licence..."
        minLength={2}
      />
      <LicencesDataTable
        getEditHref={(row: LicenceType) => `/licence/${row.id}`}
        onDelete={(row: LicenceType) => setDeleteLicence(row)}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv"
        className="hidden"
        onChange={handleImportFile}
      />
      <UfolepImportDialog
        open={ufolepImportOpen}
        onClose={() => setUfolepImportOpen(false)}
        onResult={result => {
          setUfolepImportOpen(false);
          showImportResult('Import UFOLEP', 'import-ufolep', result);
        }}
      />
      <ImportResultDialog
        label={importDone?.label ?? ''}
        result={importDone?.result ?? null}
        onDownload={() => importDone && downloadCsv(importDone.result.report, importDone.filename)}
        onClose={() => setImportDone(null)}
      />
    </Layout>
  );
}

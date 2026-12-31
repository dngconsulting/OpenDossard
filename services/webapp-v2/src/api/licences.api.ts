import type { LicenceType, PaginatedResponse, PaginationParams } from '@/types/licences';

import { buildQueryString } from './_query-string';
import { apiClient } from './client';

export type CreateLicenceDto = {
  name: string;
  firstName: string;
  licenceNumber?: string;
  gender: string;
  /** Facultative pour une licence UFOLEP. */
  birthYear?: string;
  dept: string;
  fede: string;
  club?: string;
  catea: string;
  catev?: string;
  catevCX?: string;
  saison?: string;
  comment?: string;
};

export type UpdateLicenceDto = Partial<CreateLicenceDto>;

export type ImportResult = {
  /** Import UFOLEP uniquement : saison en cours à la date du fichier. */
  saison?: string;
  summary: {
    /** Nombre de lignes du fichier importé. */
    total: number;
    created: number;
    updated: number;
    unchanged: number;
    skipped: number;
    clubsLinked: number;
    clubsCreated: number;
  };
  /** Rapport CSV : une ligne par ligne du fichier et par club créé ou lié, triées par club puis résultat. */
  report: string;
};

export const licencesApi = {
  getAll: (params: PaginationParams = {}): Promise<PaginatedResponse<LicenceType>> =>
    apiClient<PaginatedResponse<LicenceType>>(`/licences${buildQueryString(params)}`),

  getById: (id: number): Promise<LicenceType> => apiClient<LicenceType>(`/licences/${id}`),

  create: (licence: CreateLicenceDto, force?: boolean): Promise<LicenceType> =>
    apiClient<LicenceType>(`/licences${force ? '?force=true' : ''}`, {
      method: 'POST',
      body: JSON.stringify(licence),
    }),

  update: (id: number, updates: UpdateLicenceDto): Promise<LicenceType> =>
    apiClient<LicenceType>(`/licences/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),

  delete: (id: number): Promise<{ success: boolean }> =>
    apiClient<{ success: boolean }>(`/licences/${id}`, {
      method: 'DELETE',
    }),

  importFsgt: (file: File): Promise<ImportResult> => {
    const formData = new FormData();
    formData.append('file', file);
    return apiClient<ImportResult>('/licences/import-fsgt', {
      method: 'POST',
      body: formData,
    });
  },

  importUfolep: (file: File): Promise<ImportResult> => {
    const formData = new FormData();
    formData.append('file', file);
    return apiClient<ImportResult>('/licences/import-ufolep', {
      method: 'POST',
      body: formData,
    });
  },
};

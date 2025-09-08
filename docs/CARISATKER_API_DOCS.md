# Carisatker API Documentation

## Overview

The Carisatker API provides endpoints to search and retrieve information about Indonesian government work units (Satuan Kerja) from the `carisatker` table in the `v3_next` database.

## Base URL

```
/api/v1/carisatker
```

## Authentication

All endpoints require Bearer token authentication via the `Authorization` header:

```
Authorization: Bearer <your-jwt-token>
```

## Endpoints

### 1. Get All Carisatker with Search

**GET** `/api/v1/carisatker`

Retrieves a list of carisatker records with optional search functionality.

#### Query Parameters

- `search` (optional): Search term for kdsatker or nmsatker
- `limit` (optional): Maximum number of results (default: 20, max: 100)

#### Example Request

```bash
curl -X GET "http://localhost:3000/api/v1/carisatker?search=SEKRETARIAT&limit=10" \
  -H "Authorization: Bearer your-jwt-token"
```

#### Example Response

```json
{
  "success": true,
  "data": [
    {
      "kdsatker": "000017",
      "nmsatker": "SEKRETARIAT JENDERAL",
      "email": "sekjen@kemenkeu.go.id",
      "kddept": "001",
      "nmdept": "Kementerian Keuangan",
      "kdunit": "001",
      "nmunit": "Sekretariat Jenderal",
      "kddekon": "001",
      "nmdekon": "Dekonsentrasi",
      "kdkanwil": "11",
      "nmkanwil": "Kanwil DJPb Provinsi DKI Jakarta",
      "kdkppn": "182",
      "nmkppn": "KPPN Jakarta I",
      "thang": "2025",
      "kpa": "Dr. John Doe, S.E., M.M.",
      "bendahara": "Jane Smith, S.Ak.",
      "ppspm": "Robert Johnson, S.E.",
      "npwp": "00.000.000.0-000.000",
      "statusblu": "0",
      "kdjendok": "DIPA"
    }
  ]
}
```

### 2. Get Carisatker by Code

**GET** `/api/v1/carisatker/{kdsatker}`

Retrieves a specific carisatker record by its code.

#### Path Parameters

- `kdsatker` (required): The carisatker code (alphanumeric, 1-10 characters)

#### Example Request

```bash
curl -X GET "http://localhost:3000/api/v1/carisatker/000017" \
  -H "Authorization: Bearer your-jwt-token"
```

#### Example Response

```json
{
  "success": true,
  "data": {
    "kdsatker": "000017",
    "nmsatker": "SEKRETARIAT JENDERAL",
    "email": "sekjen@kemenkeu.go.id",
    "kddept": "001",
    "nmdept": "Kementerian Keuangan",
    "kdunit": "001",
    "nmunit": "Sekretariat Jenderal",
    "kddekon": "001",
    "nmdekon": "Dekonsentrasi",
    "kdkanwil": "11",
    "nmkanwil": "Kanwil DJPb Provinsi DKI Jakarta",
    "kdkppn": "182",
    "nmkppn": "KPPN Jakarta I",
    "thang": "2025",
    "kpa": "Dr. John Doe, S.E., M.M.",
    "bendahara": "Jane Smith, S.Ak.",
    "ppspm": "Robert Johnson, S.E.",
    "npwp": "00.000.000.0-000.000",
    "statusblu": "0",
    "kdjendok": "DIPA"
  }
}
```

## Error Responses

### 400 Bad Request

```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    {
      "field": "kdsatker",
      "message": "Kdsatker must contain only alphanumeric characters",
      "value": "invalid@code"
    }
  ]
}
```

### 401 Unauthorized

```json
{
  "success": false,
  "message": "Access denied. No token provided."
}
```

### 404 Not Found

```json
{
  "success": false,
  "message": "Carisatker not found"
}
```

### 500 Internal Server Error

```json
{
  "success": false,
  "message": "Failed to retrieve carisatker data",
  "error": "Internal server error"
}
```

## Field Descriptions

| Field     | Type   | Description                     |
| --------- | ------ | ------------------------------- |
| kdsatker  | String | Kode satuan kerja (primary key) |
| nmsatker  | String | Nama satuan kerja               |
| email     | String | Email satker                    |
| kddept    | String | Kode departemen                 |
| nmdept    | String | Nama departemen                 |
| kdunit    | String | Kode unit eselon I              |
| nmunit    | String | Nama unit eselon I              |
| kddekon   | String | Kode dekonsentrasi              |
| nmdekon   | String | Nama dekonsentrasi              |
| kdkanwil  | String | Kode kanwil DJPb                |
| nmkanwil  | String | Nama kanwil DJPb                |
| kdkppn    | String | Kode KPPN                       |
| nmkppn    | String | Nama KPPN                       |
| thang     | String | Tahun anggaran                  |
| kpa       | String | Nama Kuasa Pengguna Anggaran    |
| bendahara | String | Nama bendahara                  |
| ppspm     | String | Nama PPSPM                      |
| npwp      | String | Nomor NPWP                      |
| statusblu | String | Status BLU (0/1)                |
| kdjendok  | String | Kode jenis dokumen              |

## Rate Limiting

API requests are limited to 100 requests per 15-minute window per IP address.

## Testing

Run the test suite with:

```bash
npm test tests/carisatker.test.js
```

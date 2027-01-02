// Generated from deploy/policies/database-contract.v1.json.
// Verify with scripts/verify-embedded-runtime-resources.mjs before production builds.
const DATABASE_CONTRACT_SOURCE = {
  "schemaVersion": 1,
  "contractId": "zimeiti-caopanshou-production-database-v1",
  "contractVersion": "20270101093000",
  "openApiProfile": "public",
  "probeMode": "read-only-postgrest-openapi",
  "requiredProbeRole": "service_role",
  "liveCatalogChecks": {
    "mode": "read-only-postgresql-catalog",
    "requiredAfterMigrationApply": true,
    "requiredBeforeCandidateActivation": true,
    "migrationLedger": {
      "relation": "supabase_migrations.schema_migrations",
      "hashColumn": "hash",
      "hashAlgorithm": "sha256-source-bytes",
      "requiredMigrations": [
        {
          "version": "20261010023000",
          "file": "supabase/migrations/20261010023000_video_generation_request_snapshot_v1.sql",
          "sha256": "30dbbaf18bed8fa7941853e5328a7a3f73a6e173f7f0fab9bc194e84052b1d05"
        },
        {
          "version": "20261010130000",
          "file": "supabase/migrations/20261010130000_image_generation_request_snapshot_v2.sql",
          "sha256": "7931645cf5584566bb2b5a87e3399de87d03c65a6865a9fab51795dd8df5902d"
        },
        {
          "version": "20261010131000",
          "file": "supabase/migrations/20261010131000_image_security_definer_owner_alignment.sql",
          "sha256": "be8d9bbcefa9e9e48b902d0e7fefc68311e4f9a3620e0d8899bad053d27ccfb5"
        },
        {
          "version": "20261010132000",
          "file": "supabase/migrations/20261010132000_video_snapshot_function_owner_alignment.sql",
          "sha256": "4c04e5e77155a36ee07840eaf102d791d71c248bab01914117e17bbe59f7a164"
        },
        {
          "version": "20261010133000",
          "file": "supabase/migrations/20261010133000_image_provider_dispatch_receipts.sql",
          "sha256": "dd06d611c50656d5bf664ea41844216c13e91b4a956e4c87794380cccc1f0201"
        },
        {
          "version": "20261010134000",
          "file": "supabase/migrations/20261010134000_video_provider_request_projection.sql",
          "sha256": "e2cb931493979a6f84a34b5f736eb474c0cec576bcb0e6cdcf41d0f6cdfd756a"
        },
        {
          "version": "20261010135000",
          "file": "supabase/migrations/20261010135000_video_reference_asset_cleanup_outbox.sql",
          "sha256": "92f48e53feb3d46f034b858a0a6315f7b56c6d390f2f5013bca7feddf1ee5655"
        },
        {
          "version": "20261010140000",
          "file": "supabase/migrations/20261010140000_shared_agent_batch_cas.sql",
          "sha256": "9aaa21f3a75a063fe3c0a675f7b46a1e5f2be1f8053c4679751fa4007bc5241c"
        },
        {
          "version": "20261012010000",
          "file": "supabase/migrations/20261012010000_image_provider_delivery.sql",
          "sha256": "21396c606c383ffe74685d4970296b4fb00434c252745a7f3f22578fc6ace2d8"
        },
        {
          "version": "20261012011000",
          "file": "supabase/migrations/20261012011000_h3_provider_delivery.sql",
          "sha256": "f64ba0095efc497fa468998a48f3ea225a440aa1a2c547b214e596ab191a03bc"
        },
        {
          "version": "20261012012000",
          "file": "supabase/migrations/20261012012000_image_ephemeral_delivery.sql",
          "sha256": "85f1ded41a617e67d61741082938fdeeb0074b520724795d9cd8124ebbf09593"
        },
        {
          "version": "20261012013000",
          "file": "supabase/migrations/20261012013000_image_model_validation_receipt_publication.sql",
          "sha256": "75053bdad5e5d668f8dd3cf824e26ebbef72b4eb8f07515cfd3a4ff695ceb8f9"
        },
        {
          "version": "20261012014000",
          "file": "supabase/migrations/20261012014000_video_snapshot_dependency_execute.sql",
          "sha256": "37ba6c09212d00649aa627426f66bdbda6fb9e3b1b0f9ed3c775d2c4304561b8"
        },
        {
          "version": "20261030010000",
          "file": "supabase/migrations/20261030010000_platform_configuration_pending_credentials.sql",
          "sha256": "2823d96c17df7126859ae1f2f626007a62838f8d8802fcadcbb3844d98e593c3"
        },
        {
          "version": "20261030020000",
          "file": "supabase/migrations/20261030020000_platform_pending_credentials_base_and_llm_removal.sql",
          "sha256": "2b0de90f3a940d855f9be68232433bb7d67321e2ca87f9a1ad3ad1efbd1c8532"
        },
        {
          "version": "20261030030000",
          "file": "supabase/migrations/20261030030000_model_pool_credential_removal_combination_guard.sql",
          "sha256": "8a54330daa13d671a3662d8ebfbb2c565ab3143f4129b6389ac55b9f97b0184e"
        },
        {
          "version": "20261030040000",
          "file": "supabase/migrations/20261030040000_video_history_unsettled_billing_protection.sql",
          "sha256": "104beaa60970d24f3f776dde831d88da4ba49d28d7b161f7406e0b03ed390ec4"
        },
        {
          "version": "20261030050000",
          "file": "supabase/migrations/20261030050000_video_credential_only_publication.sql",
          "sha256": "6ea6cea3b9b03ba1688e75ac344cda4425cb8cd967330ef3d666998a4accc069"
        },
        {
          "version": "20261030060000",
          "file": "supabase/migrations/20261030060000_video_pricing_only_publication.sql",
          "sha256": "53ae17629297d1dab7d8c049143774358c56bdd5082796ce331ab123f1fd11f1"
        },
        {
          "version": "20261030070000",
          "file": "supabase/migrations/20261030070000_video_upsert_publication.sql",
          "sha256": "6bf7670160b5d7291da3a18d52561714c17964126dcb4edda232f57f262eb438"
        },
        {
          "version": "20261030080000",
          "file": "supabase/migrations/20261030080000_gaorui_provider_asset_operations.sql",
          "sha256": "0c0dc5115f083ee3d260f895307b7912b26789c3d64e5854391151874bd1a007"
        },
        {
          "version": "20261031010000",
          "file": "supabase/migrations/20261031010000_digital_human_asset_preflight.sql",
          "sha256": "35d412828f7128797f01f6387ccd7281c474126159d4f069a38de6c4f40a6a1e"
        },
        {
          "version": "20261103010000",
          "file": "supabase/migrations/20261103010000_agent_catalog_publications.sql",
          "sha256": "d2a747d4d454ae609b9d5a55b4b3ad78fcc49f230cd77704362c453a0e397745"
        },
        {
          "version": "20261104010000",
          "file": "supabase/migrations/20261104010000_reviewed_text_history.sql",
          "sha256": "33a61d1a6fe41b029945ee26bd290014b8767c0fa3271f4c564a7fb1bb8aca42"
        },
        {
          "version": "20261231124500",
          "file": "supabase/migrations/20261231124500_agent_avatar_owner_type.sql",
          "sha256": "a680394e1a3e85156f6517bfc44f1b87b415f4100981b2a18b8cf006e98f21d5"
        },
        {
          "version": "20261231143000",
          "file": "supabase/migrations/20261231143000_cami_admin_self_redemption.sql",
          "sha256": "c85e66f9211a6b67f2eed7b1c161a3441c921787925ac9a7b433e41ec9801d40"
        },
        {
          "version": "20261231151000",
          "file": "supabase/migrations/20261231151000_operating_review.sql",
          "sha256": "de0cb5fa55708b12055ca4bf32a16baa63dd896a0a7584ecaf0d13cea44dc081"
        },
        {
          "version": "20270101050000",
          "file": "supabase/migrations/20270101050000_feishu_business_bridge.sql",
          "sha256": "5ab3063c0476319ea5f2e6f0623ffde5e8ed7e23dcb7864568c6672afd92eb78"
        },
        {
          "version": "20270101093000",
          "file": "supabase/migrations/20270101093000_managed_service_grants.sql",
          "sha256": "323c2507a73bf0c8a8e51cb02610d4eba0e553e4c2cf6a9dfc5ebe805a597499"
        }
      ]
    },
    "relationSemantics": [
      {
        "relation": "public.image_generation_requests",
        "requiredColumns": [
          {
            "name": "provider_dispatch_receipt",
            "type": "jsonb"
          },
          {
            "name": "provider_submission_receipt",
            "type": "jsonb"
          }
        ],
        "requiredConstraints": [
          {
            "name": "image_generation_requests_provider_receipt_order",
            "validated": true,
            "definitionTokens": [
              "provider_submission_receipt IS NULL",
              "provider_dispatch_receipt IS NOT NULL"
            ]
          }
        ]
      },
      {
        "relation": "public.video_reference_asset_cleanup_outbox",
        "requiredOwnerRelation": "public.video_tasks",
        "rlsRequired": true,
        "forbiddenPrivilegePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated",
          "service_role"
        ],
        "requiredColumns": [
          {
            "name": "asset_ref",
            "type": "text"
          },
          {
            "name": "user_file_id",
            "type": "text"
          },
          {
            "name": "user_id",
            "type": "text"
          },
          {
            "name": "storage_provider",
            "type": "text"
          },
          {
            "name": "storage_key",
            "type": "text"
          },
          {
            "name": "source",
            "type": "text"
          },
          {
            "name": "file_category",
            "type": "text"
          },
          {
            "name": "upload_session",
            "type": "text"
          },
          {
            "name": "state",
            "type": "text"
          },
          {
            "name": "attempts",
            "type": "integer"
          },
          {
            "name": "last_error_code",
            "type": "text"
          },
          {
            "name": "registered_at",
            "type": "timestamp with time zone"
          },
          {
            "name": "claimed_at",
            "type": "timestamp with time zone"
          },
          {
            "name": "object_deleted_at",
            "type": "timestamp with time zone"
          },
          {
            "name": "completed_at",
            "type": "timestamp with time zone"
          },
          {
            "name": "updated_at",
            "type": "timestamp with time zone"
          }
        ],
        "requiredConstraints": []
      },
      {
        "relation": "public.autodl_h3_jobs",
        "requiredColumns": [],
        "requiredConstraints": [
          {
            "name": "autodl_h3_jobs_success_asset_check",
            "validated": true,
            "definitionTokens": [
              "SUCCEEDED",
              "result_asset_url IS NOT NULL",
              "^object://tencent_cos/",
              "COALESCE",
              "autodl_h3_provider_delivery_url_valid(result_asset_url, upstream_task_id)"
            ]
          }
        ]
      },
      {
        "relation": "public.autodl_h3_settlements",
        "requiredColumns": [],
        "requiredConstraints": [
          {
            "name": "autodl_h3_settlement_asset_check",
            "validated": true,
            "definitionTokens": [
              "^object://tencent_cos/",
              "COALESCE",
              "autodl_h3_provider_delivery_url_valid(stable_asset_url, upstream_task_id)"
            ]
          }
        ]
      },
      {
        "relation": "public.video_tasks",
        "requiredColumns": [
          {
            "name": "provider_asset_preparation",
            "type": "jsonb"
          }
        ],
        "requiredConstraints": [
          {
            "name": "video_tasks_provider_asset_preparation_object",
            "validated": true,
            "definitionTokens": [
              "provider_asset_preparation",
              "jsonb_typeof",
              "object"
            ]
          }
        ]
      },
      {
        "relation": "public.gaorui_provider_asset_operations",
        "requiredOwnerRole": "zimeiti_owner",
        "rlsRequired": true,
        "forbiddenPrivilegePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated",
          "service_role"
        ],
        "requiredColumns": [
          {
            "name": "scope_key",
            "type": "text"
          },
          {
            "name": "operation_id",
            "type": "uuid"
          },
          {
            "name": "scope",
            "type": "jsonb"
          },
          {
            "name": "claim_token",
            "type": "uuid"
          },
          {
            "name": "state",
            "type": "text"
          },
          {
            "name": "result",
            "type": "jsonb"
          },
          {
            "name": "error_code",
            "type": "text"
          },
          {
            "name": "budget_authorization_id",
            "type": "text"
          },
          {
            "name": "maximum_charge_cny",
            "type": "numeric"
          },
          {
            "name": "created_at",
            "type": "timestamp with time zone"
          },
          {
            "name": "updated_at",
            "type": "timestamp with time zone"
          }
        ],
        "requiredConstraints": []
      },
      {
        "relation": "public.feishu_account_bindings",
        "rlsRequired": true,
        "forbiddenPrivilegePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "requiredColumns": [
          {
            "name": "id",
            "type": "uuid"
          },
          {
            "name": "tenant_key",
            "type": "text"
          },
          {
            "name": "union_id",
            "type": "text"
          },
          {
            "name": "user_id",
            "type": "text"
          },
          {
            "name": "auth_session_id",
            "type": "text"
          },
          {
            "name": "step_up_hash",
            "type": "text"
          },
          {
            "name": "expires_at",
            "type": "timestamp with time zone"
          },
          {
            "name": "revoked_at",
            "type": "timestamp with time zone"
          },
          {
            "name": "created_at",
            "type": "timestamp with time zone"
          },
          {
            "name": "updated_at",
            "type": "timestamp with time zone"
          }
        ],
        "requiredConstraints": []
      },
      {
        "relation": "public.feishu_bridge_nonces",
        "rlsRequired": true,
        "forbiddenPrivilegePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "requiredColumns": [
          {
            "name": "nonce",
            "type": "uuid"
          },
          {
            "name": "actor_hash",
            "type": "text"
          },
          {
            "name": "expires_at",
            "type": "timestamp with time zone"
          },
          {
            "name": "created_at",
            "type": "timestamp with time zone"
          }
        ],
        "requiredConstraints": []
      },
      {
        "relation": "public.feishu_export_jobs",
        "rlsRequired": true,
        "forbiddenPrivilegePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "requiredColumns": [
          {
            "name": "id",
            "type": "uuid"
          },
          {
            "name": "binding_id",
            "type": "uuid"
          },
          {
            "name": "user_id",
            "type": "text"
          },
          {
            "name": "request_key",
            "type": "text"
          },
          {
            "name": "dataset",
            "type": "text"
          },
          {
            "name": "criteria",
            "type": "jsonb"
          },
          {
            "name": "state",
            "type": "text"
          },
          {
            "name": "row_count",
            "type": "integer"
          },
          {
            "name": "payload",
            "type": "jsonb"
          },
          {
            "name": "error_code",
            "type": "text"
          },
          {
            "name": "expires_at",
            "type": "timestamp with time zone"
          },
          {
            "name": "lease_id",
            "type": "uuid"
          },
          {
            "name": "lease_until",
            "type": "timestamp with time zone"
          },
          {
            "name": "created_at",
            "type": "timestamp with time zone"
          },
          {
            "name": "completed_at",
            "type": "timestamp with time zone"
          }
        ],
        "requiredConstraints": []
      },
      {
        "relation": "public.feishu_bridge_audit",
        "rlsRequired": true,
        "forbiddenPrivilegePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "requiredColumns": [
          {
            "name": "id",
            "type": "bigint"
          },
          {
            "name": "actor_hash",
            "type": "text"
          },
          {
            "name": "user_id",
            "type": "text"
          },
          {
            "name": "operation",
            "type": "text"
          },
          {
            "name": "resource_id",
            "type": "text"
          },
          {
            "name": "outcome",
            "type": "text"
          },
          {
            "name": "created_at",
            "type": "timestamp with time zone"
          }
        ],
        "requiredConstraints": []
      },
      {
        "relation": "public.operation_fault_resolutions",
        "rlsRequired": true,
        "forbiddenPrivilegePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "requiredColumns": [
          {
            "name": "fingerprint",
            "type": "text"
          },
          {
            "name": "fixed_version",
            "type": "text"
          },
          {
            "name": "fixed_at",
            "type": "timestamp with time zone"
          },
          {
            "name": "fixed_by",
            "type": "text"
          }
        ],
        "requiredConstraints": []
      }
    ],
    "functionSecurityGroups": [
      {
        "id": "image-generation-request",
        "ownerRelation": "public.image_generation_requests",
        "ownerMustMatchRelationOwner": true,
        "securityDefinerRequired": true,
        "searchPath": [
          "public",
          "pg_temp"
        ],
        "requiredNonOwnerExecuteGrantees": [
          "service_role"
        ],
        "allowedEffectiveExecutePrincipals": [
          "relation_owner",
          "service_role"
        ],
        "superuserInherentPrivilegeExcluded": true,
        "forbiddenExecutePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "functions": [
          "public.claim_image_generation_request_v2(text,text,text,text,text,text,jsonb)",
          "public.reconcile_stale_image_generation_request_atomic(text,text,integer)",
          "public.record_image_provider_dispatch_receipt_atomic(text,text,text,text,jsonb)",
          "public.record_image_provider_submission_receipt_atomic(text,text,text,text,text,jsonb)"
        ],
        "requiredDefinitionTokens": {
          "public.reconcile_stale_image_generation_request_atomic(text,text,integer)": [
            "provider_evidence_present"
          ],
          "public.record_image_provider_dispatch_receipt_atomic(text,text,text,text,jsonb)": [
            "IMAGE_PROVIDER_DISPATCH_RECEIPT_INVALID",
            "requestProjection.referenceCount="
          ],
          "public.record_image_provider_submission_receipt_atomic(text,text,text,text,text,jsonb)": [
            "IMAGE_PROVIDER_SUBMISSION_RECEIPT_INVALID",
            "providerAcknowledgementField="
          ]
        }
      },
      {
        "id": "image-provider-reconciliation-owner-helper",
        "ownerRelation": "public.image_generation_requests",
        "ownerMustMatchRelationOwner": true,
        "securityDefinerRequired": true,
        "searchPath": [
          "public",
          "pg_temp"
        ],
        "requiredNonOwnerExecuteGrantees": [],
        "allowedEffectiveExecutePrincipals": [
          "relation_owner"
        ],
        "superuserInherentPrivilegeExcluded": true,
        "forbiddenExecutePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated",
          "service_role"
        ],
        "functions": [
          "public.reconcile_stale_image_generation_request_without_provider_receipt(text,text,integer)"
        ]
      },
      {
        "id": "video-generation-request-snapshot",
        "ownerRelation": "public.video_tasks",
        "ownerMustMatchRelationOwner": true,
        "securityDefinerRequired": true,
        "searchPath": [
          "public",
          "pg_temp"
        ],
        "requiredNonOwnerExecuteGrantees": [
          "service_role"
        ],
        "allowedEffectiveExecutePrincipals": [
          "relation_owner",
          "service_role"
        ],
        "superuserInherentPrivilegeExcluded": true,
        "forbiddenExecutePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "functions": [
          "public.persist_video_generation_request_snapshot_v1_atomic(text,text,text,jsonb,text)",
          "public.reserve_video_generation_task_request_snapshot_v1_atomic(text,text,text,text,text,numeric,numeric,text,numeric,boolean,boolean,jsonb,jsonb,text,text,text,text,text,integer,text,text,text,text,text,text,numeric,text)",
          "public.reserve_queued_digital_video_task_request_snapshot_v1_atomic(jsonb,jsonb,jsonb,jsonb,text)"
        ]
      },
      {
        "id": "video-provider-request-projection",
        "ownerRelation": "public.video_tasks",
        "ownerMustMatchRelationOwner": true,
        "securityDefinerRequired": true,
        "searchPath": [
          "public",
          "pg_temp"
        ],
        "requiredNonOwnerExecuteGrantees": [
          "service_role"
        ],
        "allowedEffectiveExecutePrincipals": [
          "relation_owner",
          "service_role"
        ],
        "superuserInherentPrivilegeExcluded": true,
        "forbiddenExecutePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "functions": [
          "public.record_video_provider_dispatch_receipt_atomic(text,text,text,jsonb)",
          "public.record_video_provider_submission_receipt_atomic(text,text,text,text,text,jsonb)"
        ],
        "requiredDefinitionTokens": {
          "public.record_video_provider_dispatch_receipt_atomic(text,text,text,jsonb)": [
            "wireBodySha256",
            "endpointPath",
            "attemptOrdinal",
            "dispatchIdentitySha256",
            "VIDEO_PROVIDER_DISPATCH_ATTEMPT_ORDINAL_CONFLICT",
            "VIDEO_PROVIDER_DUPLICATE_WIRE_BODY_CONFLICT"
          ],
          "public.record_video_provider_submission_receipt_atomic(text,text,text,text,text,jsonb)": [
            "dispatchReceiptSha256",
            "dispatchIdentitySha256s",
            "dispatchAttemptCount",
            "VIDEO_PROVIDER_SUBMISSION_RECEIPT_WITHOUT_V2_DISPATCH"
          ]
        }
      },
      {
        "id": "video-reference-asset-reservation-guard",
        "ownerRelation": "public.video_tasks",
        "ownerMustMatchRelationOwner": true,
        "securityDefinerRequired": true,
        "searchPath": [
          "public",
          "pg_temp"
        ],
        "requiredNonOwnerExecuteGrantees": [],
        "allowedEffectiveExecutePrincipals": [
          "relation_owner"
        ],
        "superuserInherentPrivilegeExcluded": true,
        "forbiddenExecutePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated",
          "service_role"
        ],
        "functions": [
          "public.guard_video_reference_assets_during_reservation_v1()"
        ],
        "requiredDefinitionTokens": {
          "public.guard_video_reference_assets_during_reservation_v1()": [
            "VIDEO_REFERENCE_ASSET_CLEANUP_IN_PROGRESS"
          ]
        }
      },
      {
        "id": "video-reference-asset-cleanup",
        "ownerRelation": "public.video_tasks",
        "ownerMustMatchRelationOwner": true,
        "securityDefinerRequired": true,
        "searchPath": [
          "public",
          "pg_temp"
        ],
        "requiredNonOwnerExecuteGrantees": [
          "service_role"
        ],
        "allowedEffectiveExecutePrincipals": [
          "relation_owner",
          "service_role"
        ],
        "superuserInherentPrivilegeExcluded": true,
        "forbiddenExecutePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "functions": [
          "public.register_video_reference_asset_guard_v1(text,text,text,text,text,text,text,text)",
          "public.claim_video_reference_asset_cleanup_v1(text,text,text,text,text,text,text,text)",
          "public.mark_video_reference_asset_object_deleted_v1(text,text)",
          "public.complete_video_reference_asset_cleanup_v1(text,text,text,text,text,text)",
          "public.record_video_reference_asset_cleanup_failure_v1(text,text,text)"
        ],
        "requiredDefinitionTokens": {
          "public.register_video_reference_asset_guard_v1(text,text,text,text,text,text,text,text)": [
            "VIDEO_REFERENCE_GUARD_IDENTITY_MISMATCH"
          ],
          "public.claim_video_reference_asset_cleanup_v1(text,text,text,text,text,text,text,text)": [
            "VIDEO_REFERENCE_DELETE_ACTIVE_TASK"
          ],
          "public.mark_video_reference_asset_object_deleted_v1(text,text)": [
            "VIDEO_REFERENCE_DELETE_STATE_INVALID"
          ],
          "public.complete_video_reference_asset_cleanup_v1(text,text,text,text,text,text)": [
            "delete from public.user_files"
          ],
          "public.record_video_reference_asset_cleanup_failure_v1(text,text,text)": [
            "VIDEO_REFERENCE_DELETE_RETRY_REQUIRED"
          ]
        }
      },
      {
        "id": "shared-agent-batch-cas",
        "ownerRelation": "public.agents",
        "ownerMustMatchRelationOwner": true,
        "securityDefinerRequired": true,
        "searchPath": [
          "public",
          "pg_temp"
        ],
        "requiredNonOwnerExecuteGrantees": [
          "service_role"
        ],
        "allowedEffectiveExecutePrincipals": [
          "relation_owner",
          "service_role"
        ],
        "superuserInherentPrivilegeExcluded": true,
        "forbiddenExecutePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "functions": [
          "public.apply_agent_reorder_cas_v1(jsonb)",
          "public.apply_coze_agent_import_cas_v1(jsonb)"
        ],
        "requiredDefinitionTokens": {
          "public.apply_agent_reorder_cas_v1(jsonb)": [
            "AGENT_REORDER_CATEGORY_INCOMPLETE",
            "AGENT_CONFIG_REVISION_CONFLICT"
          ],
          "public.apply_coze_agent_import_cas_v1(jsonb)": [
            "pg_advisory_xact_lock",
            "COZE_IMPORT_INSERT_TARGET_EXISTS",
            "AGENT_CONFIG_REVISION_CONFLICT_AFTER_LOCK"
          ]
        }
      },
      {
        "id": "image-provider-delivery",
        "ownerRelation": "public.image_generation_requests",
        "ownerMustMatchRelationOwner": true,
        "securityDefinerRequired": true,
        "searchPath": [
          "public",
          "pg_temp"
        ],
        "requiredNonOwnerExecuteGrantees": [
          "service_role"
        ],
        "allowedEffectiveExecutePrincipals": [
          "relation_owner",
          "service_role"
        ],
        "superuserInherentPrivilegeExcluded": true,
        "forbiddenExecutePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "functions": [
          "public.finalize_image_provider_delivery(text,text,text)",
          "public.mark_image_provider_source_expired(text,text,text)",
          "public.complete_image_ephemeral_delivery(text,text,text,text,text,text,text,jsonb)"
        ]
      },
      {
        "id": "h3-provider-delivery-finalizer",
        "ownerRelation": "public.video_tasks",
        "ownerMustMatchRelationOwner": true,
        "securityDefinerRequired": true,
        "searchPath": [
          "public",
          "pg_temp"
        ],
        "requiredNonOwnerExecuteGrantees": [
          "service_role"
        ],
        "allowedEffectiveExecutePrincipals": [
          "relation_owner",
          "service_role"
        ],
        "superuserInherentPrivilegeExcluded": true,
        "forbiddenExecutePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "functions": [
          "public.autodl_h3_finalize_video_provider_url(uuid,text,text,text,text,text,text,bigint,text,numeric,numeric,bigint)"
        ]
      },
      {
        "id": "h3-provider-delivery-marker",
        "ownerRelation": "public.video_tasks",
        "ownerMustMatchRelationOwner": true,
        "securityDefinerRequired": false,
        "searchPath": [
          "public",
          "pg_temp"
        ],
        "requiredNonOwnerExecuteGrantees": [
          "service_role"
        ],
        "allowedEffectiveExecutePrincipals": [
          "relation_owner",
          "service_role"
        ],
        "superuserInherentPrivilegeExcluded": true,
        "forbiddenExecutePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "functions": [
          "public.autodl_h3_provider_delivery_v1_ready()"
        ]
      },
      {
        "id": "image-model-receipt-publication",
        "ownerRelation": "public.cover_models",
        "ownerMustMatchRelationOwner": true,
        "securityDefinerRequired": true,
        "searchPath": [
          "public",
          "pg_temp"
        ],
        "requiredNonOwnerExecuteGrantees": [
          "service_role"
        ],
        "allowedEffectiveExecutePrincipals": [
          "relation_owner",
          "service_role"
        ],
        "superuserInherentPrivilegeExcluded": true,
        "forbiddenExecutePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "functions": [
          "public.publish_image_model_validation_receipt(text,text,text,text,boolean,boolean,text,bigint,text,jsonb)"
        ]
      },
      {
        "id": "video-history-purge-billing-protection",
        "ownerRelation": "public.video_tasks",
        "ownerMustMatchRelationOwner": false,
        "requiredOwnerRole": "postgres",
        "securityDefinerRequired": true,
        "searchPath": [
          "public",
          "pg_temp"
        ],
        "requiredNonOwnerExecuteGrantees": [
          "service_role"
        ],
        "allowedEffectiveExecutePrincipals": [
          "function_owner",
          "service_role"
        ],
        "superuserInherentPrivilegeExcluded": true,
        "forbiddenExecutePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "functions": [
          "public.purge_expired_video_history(integer,integer)"
        ],
        "requiredSourceSha256": {
          "public.purge_expired_video_history(integer,integer)": "b9258ff96251b71b8f441a7cb8afb910c53f9422207d353269f18360ff0f7cec"
        }
      },
      {
        "id": "gaorui-person-reference-assets",
        "ownerRelation": "public.user_files",
        "ownerMustMatchRelationOwner": false,
        "requiredOwnerRole": "zimeiti_owner",
        "securityDefinerRequired": true,
        "searchPath": [
          "pg_catalog",
          "public"
        ],
        "requiredNonOwnerExecuteGrantees": [
          "service_role"
        ],
        "allowedEffectiveExecutePrincipals": [
          "function_owner",
          "service_role"
        ],
        "superuserInherentPrivilegeExcluded": true,
        "forbiddenExecutePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "functions": [
          "public.claim_gaorui_provider_person_asset_v1(text,jsonb,uuid,text,numeric)",
          "public.settle_gaorui_provider_person_asset_v1(text,uuid,text,jsonb,text)"
        ],
        "requiredSourceSha256": {
          "public.claim_gaorui_provider_person_asset_v1(text,jsonb,uuid,text,numeric)": "d5c4ac422afa02ed51862f633218487f48087836f57d4f1ad65825578d6d997b",
          "public.settle_gaorui_provider_person_asset_v1(text,uuid,text,jsonb,text)": "9a1cab4fbf54c9b5291d575ed92ae525be307b5be700fe586d3757d9cbd60c3a"
        }
      },
      {
        "id": "digital-human-asset-preflight",
        "ownerRelation": "public.user_files",
        "ownerMustMatchRelationOwner": false,
        "requiredOwnerRole": "zimeiti_owner",
        "securityDefinerRequired": true,
        "searchPath": [
          "pg_catalog",
          "pg_temp"
        ],
        "requiredNonOwnerExecuteGrantees": [
          "service_role"
        ],
        "allowedEffectiveExecutePrincipals": [
          "function_owner",
          "service_role"
        ],
        "superuserInherentPrivilegeExcluded": true,
        "forbiddenExecutePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "functions": [
          "public.read_gaorui_person_asset_preflight_v1(text,text,text,text,text)"
        ],
        "requiredSourceSha256": {
          "public.read_gaorui_person_asset_preflight_v1(text,text,text,text,text)": "3501638a81e522af349b44c053b9c859ac6626da40c9d365abdae4db48d6d411"
        },
        "requiredDefinitionTokens": {
          "public.read_gaorui_person_asset_preflight_v1(text,text,text,text,text)": [
            "STABLE",
            "SECURITY DEFINER",
            "operation.scope->>'user_id' = p_user_id",
            "operation.scope->>'owned_asset_id' = p_owned_asset_id",
            "operation.scope->>'model_id' = p_model_id",
            "operation.scope->>'provider_origin' = p_provider_origin",
            "operation.scope->>'credential_binding_fingerprint' = p_credential_binding_fingerprint",
            "EXISTS",
            "public.user_files",
            "asset.id::text = p_owned_asset_id",
            "asset.user_id::text = p_user_id",
            "asset.storage_key = operation.scope->>'storage_key'",
            "asset.file_category = 'image'",
            "asset.source = 'digital-human-input'",
            "asset.storage_provider = 'tencent_cos'",
            "nullif(to_jsonb(asset)->>'deleted_at', '') IS NULL",
            "coalesce(to_jsonb(asset)->>'is_deleted', 'false') <> 'true'",
            "nullif(asset.meta->>'deleted_at', '') IS NULL",
            "nullif(asset.meta->>'deletedAt', '') IS NULL",
            "coalesce(asset.meta->>'deleted', 'false') <> 'true'",
            "LIMIT 101"
          ]
        }
      },
      {
        "id": "agent-catalog-publication-invoker",
        "ownerRelation": "public.agents",
        "ownerMustMatchRelationOwner": false,
        "requiredOwnerRole": "postgres",
        "securityDefinerRequired": false,
        "searchPath": [
          "pg_catalog",
          "public"
        ],
        "requiredNonOwnerExecuteGrantees": [
          "service_role"
        ],
        "allowedEffectiveExecutePrincipals": [
          "function_owner",
          "service_role"
        ],
        "superuserInherentPrivilegeExcluded": true,
        "forbiddenExecutePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "functions": [
          "public.agent_catalog_canonical_json_v1(jsonb)",
          "public.agent_catalog_projection_v1(public.agents)",
          "public.agent_catalog_utf16_v1(text)",
          "public.apply_agent_catalog_publication_v1(text,text,jsonb,jsonb,text,jsonb)",
          "public.read_agent_catalog_model_guard_v1(uuid)",
          "public.read_agent_catalog_publication_index_v1(text,text)",
          "public.read_agent_catalog_publication_v1(text)"
        ],
        "requiredSourceSha256": {
          "public.agent_catalog_canonical_json_v1(jsonb)": "d230b4e4ffe6d8204ee4ac3d2030dc30f8b26dedeab14b6ea8d00e3dc03f564e",
          "public.agent_catalog_projection_v1(public.agents)": "1d9fb6ba4019d6986a0758b6fc17476a577d5b65ed25f01aafb22b47f0cffe9a",
          "public.agent_catalog_utf16_v1(text)": "270e80afa92c2812d68b90fc1a70d55df9937faf5a01f9c3ca380197a95638ef",
          "public.apply_agent_catalog_publication_v1(text,text,jsonb,jsonb,text,jsonb)": "386c1c8b8fd620ebccb8eaef563935d68ec267b1f962a1ad9e6785e23a00d001",
          "public.read_agent_catalog_model_guard_v1(uuid)": "36020454bff4674a0c96a990386af6976afc0dcd7d1f9911d64187ff5160fbf6",
          "public.read_agent_catalog_publication_index_v1(text,text)": "dc85077a7303db4c48dcf1caf024e85fbdec7568fbc08f16a64ff2a213b78af8",
          "public.read_agent_catalog_publication_v1(text)": "a029625e856f9af4eade0ef45d2d6e1325f6b97af6ac6cda70a12776cf8b9434"
        }
      },
      {
        "id": "agent-catalog-owner-lock",
        "ownerRelation": "public.agents",
        "ownerMustMatchRelationOwner": false,
        "requiredOwnerRole": "postgres",
        "securityDefinerRequired": true,
        "searchPath": [
          "pg_catalog",
          "public"
        ],
        "requiredNonOwnerExecuteGrantees": [
          "service_role"
        ],
        "allowedEffectiveExecutePrincipals": [
          "function_owner",
          "service_role"
        ],
        "superuserInherentPrivilegeExcluded": true,
        "forbiddenExecutePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "functions": [
          "public.lock_agent_catalog_publication_owner_v1(text,text,boolean)"
        ],
        "requiredSourceSha256": {
          "public.lock_agent_catalog_publication_owner_v1(text,text,boolean)": "9ab2909b4b876b3ac545058e5a5dcee368a2c49f1e0b8c9480850ce82214d97b"
        }
      },
      {
        "id": "agent-catalog-number-codec",
        "ownerRelation": "public.agents",
        "ownerMustMatchRelationOwner": false,
        "requiredOwnerRole": "postgres",
        "securityDefinerRequired": false,
        "searchPath": [
          "pg_catalog",
          "public"
        ],
        "requiredNonOwnerExecuteGrantees": [
          "service_role"
        ],
        "allowedEffectiveExecutePrincipals": [
          "function_owner",
          "service_role"
        ],
        "superuserInherentPrivilegeExcluded": true,
        "forbiddenExecutePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "functions": [
          "public.agent_catalog_number_v1(numeric)"
        ],
        "requiredSourceSha256": {
          "public.agent_catalog_number_v1(numeric)": "69ab91b41449b47301b37edc70dc18ff0fc48d3687cdff4b2054045eed386b5d"
        },
        "additionalSettings": [
          "extra_float_digits=3"
        ]
      },
      {
        "id": "reviewed-text-activation",
        "ownerRelation": "public.agents",
        "ownerMustMatchRelationOwner": false,
        "requiredOwnerRole": "postgres",
        "securityDefinerRequired": false,
        "searchPath": [
          "pg_catalog",
          "public"
        ],
        "requiredNonOwnerExecuteGrantees": [
          "service_role"
        ],
        "allowedEffectiveExecutePrincipals": [
          "function_owner",
          "service_role"
        ],
        "superuserInherentPrivilegeExcluded": true,
        "forbiddenExecutePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "functions": [
          "public.activate_reviewed_deepseek_history_v1(text,text,uuid,text,text,text)"
        ],
        "requiredSourceSha256": {
          "public.activate_reviewed_deepseek_history_v1(text,text,uuid,text,text,text)": "362e3149a9fc652ca08ccaba3011b0d0245d4d17c3d35903e917cee2a179f0aa"
        }
      },
      {
        "id": "reviewed-text-owner-locks",
        "ownerRelation": "public.agents",
        "ownerMustMatchRelationOwner": false,
        "requiredOwnerRole": "postgres",
        "securityDefinerRequired": true,
        "searchPath": [
          "pg_catalog",
          "public"
        ],
        "requiredNonOwnerExecuteGrantees": [
          "service_role"
        ],
        "allowedEffectiveExecutePrincipals": [
          "function_owner",
          "service_role"
        ],
        "superuserInherentPrivilegeExcluded": true,
        "forbiddenExecutePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "functions": [
          "public.lock_reviewed_deepseek_history_v1(text,uuid,text,text,text)",
          "public.lock_reviewed_text_activation_owner_v1(text,text)"
        ],
        "requiredSourceSha256": {
          "public.lock_reviewed_deepseek_history_v1(text,uuid,text,text,text)": "3b44fd5bfcd0b7603207016c415952234e0618f22f09a04a6b6e5d6879b6f3a9",
          "public.lock_reviewed_text_activation_owner_v1(text,text)": "01138d5cee7c9a8d23babef02fd0288db35f04a3150e0db9d19c90919e9aae2d"
        }
      },
      {
        "id": "feishu-business-bridge",
        "ownerRelation": "public.feishu_export_jobs",
        "ownerMustMatchRelationOwner": true,
        "securityDefinerRequired": false,
        "searchPath": [
          "pg_catalog",
          "public"
        ],
        "requiredNonOwnerExecuteGrantees": [
          "service_role"
        ],
        "allowedEffectiveExecutePrincipals": [
          "function_owner",
          "service_role"
        ],
        "superuserInherentPrivilegeExcluded": true,
        "forbiddenExecutePrincipals": [
          "PUBLIC",
          "anon",
          "authenticated"
        ],
        "functions": [
          "public.claim_feishu_export(uuid,text,text,text,jsonb)",
          "public.maintain_feishu_bridge()",
          "public.feishu_business_snapshot(text,date,date,text[])"
        ]
      }
    ],
    "functionDependencyEdges": [
      {
        "caller": "public.reserve_video_generation_task_request_snapshot_v1_atomic(text,text,text,text,text,numeric,numeric,text,numeric,boolean,boolean,jsonb,jsonb,text,text,text,text,text,integer,text,text,text,text,text,text,numeric,text)",
        "callee": "public.reserve_video_generation_task_routing_atomic(text,text,text,text,text,numeric,numeric,text,numeric,boolean,boolean,jsonb,text,text,text,text,integer,text,text,text,text,text,text,numeric,text)",
        "ownerRelation": "public.video_tasks"
      },
      {
        "caller": "public.reserve_queued_digital_video_task_request_snapshot_v1_atomic(jsonb,jsonb,jsonb,jsonb,text)",
        "callee": "public.reserve_queued_digital_video_task_routing_atomic(jsonb,jsonb,jsonb)",
        "ownerRelation": "public.video_tasks"
      }
    ],
    "triggerSemantics": [
      {
        "relation": "public.video_tasks",
        "name": "video_tasks_reference_asset_reservation_guard",
        "function": "public.guard_video_reference_assets_during_reservation_v1()",
        "enabled": true
      }
    ],
    "h3ProviderUrlPredicate": {
      "signature": "public.autodl_h3_provider_delivery_url_valid(text,text)",
      "ownerRelation": "public.video_tasks",
      "securityDefinerRequired": false,
      "volatility": "i",
      "strict": true,
      "searchPath": [
        "public",
        "pg_temp"
      ],
      "requiredExecuteGrantee": "PUBLIC",
      "sourceSha256": "6a82bd7745258d692bd2cf560c811237e20b6ab52c54231281dd675d201d52ca",
      "sourceMigration": "supabase/migrations/20261012011000_h3_provider_delivery.sql"
    }
  },
  "tables": [
    {
      "name": "admin_access_profiles",
      "feature": "admin-access-authority",
      "columns": [
        "user_id",
        "admin_level",
        "permission_keys",
        "revision",
        "checksum",
        "is_active",
        "created_at",
        "updated_at",
        "created_by",
        "updated_by"
      ]
    },
    {
      "name": "admin_permission_catalog",
      "feature": "admin-access-authority",
      "columns": [
        "permission_key",
        "group_key",
        "label",
        "description",
        "risk_level",
        "step_up_required",
        "sort_order",
        "is_active",
        "is_delegable",
        "dependency_keys"
      ]
    },
    {
      "name": "users",
      "feature": "account-wallet-voice",
      "columns": [
        "id",
        "credits",
        "cash_balance",
        "total_credits_recharged",
        "total_credits_consumed",
        "total_cash_recharged",
        "total_cash_consumed",
        "voice_clone_authorized",
        "updated_at"
      ]
    },
    {
      "name": "user_appearance_preferences",
      "feature": "account-appearance-preference",
      "columns": [
        "user_id",
        "theme_key",
        "mode_preference",
        "ip_hash",
        "expires_at",
        "created_at",
        "updated_at"
      ]
    },
    {
      "name": "user_auth_sessions",
      "feature": "account-auth-sessions",
      "columns": [
        "id",
        "user_id",
        "session_id",
        "ip_hash",
        "user_agent_hash",
        "created_at",
        "expires_at",
        "revoked_at",
        "revoke_reason"
      ]
    },
    {
      "name": "agent_favorites",
      "feature": "account-agent-favorites",
      "columns": [
        "id",
        "user_id",
        "agent_id",
        "created_at"
      ]
    },
    {
      "name": "revenue_records",
      "feature": "revenue-audit",
      "columns": [
        "id",
        "user_id",
        "model_id",
        "task_id",
        "cost_price",
        "selling_price",
        "profit",
        "is_admin",
        "record_type",
        "credits_charged",
        "cash_charged",
        "created_at"
      ]
    },
    {
      "name": "credit_transactions",
      "feature": "wallet",
      "columns": [
        "id",
        "user_id",
        "amount",
        "type",
        "transaction_type",
        "balance_after",
        "description",
        "metadata"
      ]
    },
    {
      "name": "cash_transactions",
      "feature": "wallet",
      "columns": [
        "id",
        "user_id",
        "amount",
        "balance_after",
        "type",
        "description",
        "reference_id",
        "metadata"
      ]
    },
    {
      "name": "wallet_operations",
      "feature": "wallet",
      "columns": [
        "id",
        "user_id",
        "wallet",
        "operation_kind",
        "idempotency_key",
        "amount",
        "delta",
        "status",
        "balance_before",
        "balance_after",
        "description",
        "metadata",
        "legacy_transaction_id",
        "created_at",
        "completed_at"
      ]
    },
    {
      "name": "wallet_ledger_entries",
      "feature": "wallet",
      "columns": [
        "id",
        "operation_id",
        "user_id",
        "wallet",
        "delta",
        "balance_before",
        "balance_after",
        "operation_kind",
        "idempotency_key",
        "description",
        "metadata",
        "created_at"
      ]
    },
    {
      "name": "user_files",
      "feature": "owned-assets",
      "columns": [
        "id",
        "user_id",
        "storage_key",
        "storage_provider",
        "created_at",
        "file_name",
        "file_category",
        "file_size",
        "content_type",
        "source",
        "meta",
        "is_public"
      ]
    },
    {
      "name": "image_generation_requests",
      "feature": "image-exactly-once",
      "columns": [
        "record_id",
        "user_id",
        "user_hash",
        "client_idempotency_key",
        "client_trace_id",
        "payload_fingerprint",
        "request_snapshot",
        "state",
        "response",
        "delivery_state",
        "delivery_asset_id",
        "provider_dispatch_receipt",
        "provider_submission_receipt",
        "failure_hidden_at",
        "created_at",
        "updated_at"
      ]
    },
    {
      "name": "cash_debt_records",
      "feature": "debt-ledger",
      "columns": [
        "id",
        "user_id",
        "amount",
        "description",
        "reference_id",
        "status",
        "created_at",
        "paid_at"
      ]
    },
    {
      "name": "password_audit_log",
      "feature": "security-audit",
      "columns": [
        "id",
        "user_id",
        "action",
        "performed_by",
        "performed_by_role",
        "performed_by_name",
        "old_hash_prefix",
        "new_hash_prefix",
        "ip_address",
        "user_agent",
        "details",
        "created_at"
      ]
    },
    {
      "name": "conversations",
      "feature": "conversation-history",
      "columns": [
        "id",
        "user_id",
        "agent_id",
        "title",
        "source",
        "created_at",
        "updated_at"
      ]
    },
    {
      "name": "conversation_messages",
      "feature": "conversation-history",
      "columns": [
        "id",
        "user_id",
        "conversation_id",
        "role",
        "content",
        "reasoning_content",
        "agent_id",
        "created_at"
      ]
    },
    {
      "name": "conversation_message_attachments",
      "feature": "conversation-history",
      "columns": [
        "id",
        "user_id",
        "conversation_id",
        "message_id",
        "asset_id",
        "created_at"
      ]
    },
    {
      "name": "text_chat_conversation_settings",
      "feature": "text-chat-controls",
      "columns": [
        "id",
        "user_id",
        "conversation_id",
        "paid_tool_authorization_enabled",
        "created_at",
        "updated_at"
      ]
    },
    {
      "name": "text_chat_memories",
      "feature": "text-chat-controls",
      "columns": [
        "id",
        "user_id",
        "content",
        "source_conversation_id",
        "created_at",
        "updated_at"
      ]
    },
    {
      "name": "extraction_attempts",
      "feature": "extraction-exactly-once",
      "columns": [
        "record_id",
        "user_id",
        "client_request_id",
        "request_kind",
        "payload_fingerprint",
        "request_snapshot",
        "state",
        "http_status",
        "response",
        "provider_task_id",
        "provider_evidence",
        "billing_evidence",
        "error_code",
        "error_message",
        "content_purged_at",
        "reconciled_by",
        "reconciled_at",
        "reconciliation_reason",
        "created_at",
        "updated_at"
      ]
    },
    {
      "name": "extraction_attempt_reconciliation_audit",
      "feature": "extraction-exactly-once",
      "columns": [
        "id",
        "record_id",
        "actor_user_id",
        "from_state",
        "to_state",
        "reason",
        "response_fingerprint",
        "provider_task_id",
        "provider_evidence",
        "billing_evidence",
        "created_at"
      ]
    },
    {
      "name": "llm_request_attempts",
      "feature": "llm-exactly-once",
      "columns": [
        "record_id",
        "user_id",
        "client_request_id",
        "payload_fingerprint",
        "state",
        "attempt_no",
        "lease_owner",
        "lease_token",
        "lease_expires_at",
        "provider_call_started_at",
        "http_status",
        "response_headers",
        "response_body",
        "response_fingerprint",
        "result_reference",
        "error_code",
        "error_message",
        "created_at",
        "updated_at"
      ]
    },
    {
      "name": "llm_request_attempt_events",
      "feature": "llm-exactly-once",
      "columns": [
        "id",
        "record_id",
        "attempt_no",
        "event_type",
        "from_state",
        "to_state",
        "lease_owner",
        "lease_token",
        "actor_user_id",
        "reason",
        "evidence",
        "created_at"
      ]
    },
    {
      "name": "short_drama_script_requests",
      "feature": "general-script-history",
      "columns": [
        "id",
        "user_id",
        "client_request_id",
        "request_hash",
        "request_snapshot",
        "surface",
        "profile_id",
        "display_title",
        "episode_count",
        "state",
        "result_payload",
        "result_hash",
        "billing_snapshot",
        "error_code",
        "error_message",
        "submitted_at",
        "updated_at",
        "completed_at"
      ]
    },
    {
      "name": "short_drama_projects",
      "feature": "short-drama",
      "columns": [
        "id",
        "user_id",
        "client_request_id",
        "request_hash",
        "title",
        "description",
        "project_type",
        "status",
        "source_payload",
        "settings",
        "revision",
        "created_at",
        "updated_at",
        "deleted_at"
      ]
    },
    {
      "name": "short_drama_project_versions",
      "feature": "short-drama",
      "columns": [
        "id",
        "project_id",
        "user_id",
        "version",
        "change_kind",
        "snapshot",
        "created_at"
      ]
    },
    {
      "name": "short_drama_entities",
      "feature": "short-drama",
      "columns": [
        "id",
        "project_id",
        "user_id",
        "entity_type",
        "entity_key",
        "name",
        "description",
        "attributes",
        "reference_asset_uri",
        "revision",
        "created_at",
        "updated_at"
      ]
    },
    {
      "name": "short_drama_shots",
      "feature": "short-drama",
      "columns": [
        "id",
        "project_id",
        "user_id",
        "sequence",
        "scene_key",
        "title",
        "narration",
        "visual_description",
        "image_prompt",
        "video_prompt",
        "negative_prompt",
        "duration_seconds",
        "aspect_ratio",
        "status",
        "metadata",
        "revision",
        "created_at",
        "updated_at"
      ]
    },
    {
      "name": "short_drama_prompt_snapshots",
      "feature": "short-drama",
      "columns": [
        "id",
        "project_id",
        "user_id",
        "stage",
        "agent_id",
        "prompt_version",
        "prompt_hash",
        "template_text",
        "variables",
        "model_public_id",
        "created_at"
      ]
    },
    {
      "name": "short_drama_jobs",
      "feature": "short-drama",
      "columns": [
        "id",
        "public_job_id",
        "project_id",
        "user_id",
        "shot_id",
        "prompt_snapshot_id",
        "client_request_id",
        "input_hash",
        "stage",
        "state",
        "provider",
        "upstream_task_id",
        "model_public_id",
        "model_id_snapshot",
        "request_payload",
        "result_payload",
        "billing_snapshot",
        "attempt_count",
        "max_attempts",
        "not_before",
        "lease_owner",
        "lease_token",
        "lease_expires_at",
        "progress",
        "error_code",
        "error_message",
        "created_at",
        "updated_at",
        "started_at",
        "completed_at"
      ]
    },
    {
      "name": "short_drama_assets",
      "feature": "short-drama",
      "columns": [
        "id",
        "project_id",
        "user_id",
        "shot_id",
        "job_id",
        "asset_role",
        "provider",
        "object_key",
        "stable_uri",
        "mime_type",
        "byte_size",
        "checksum_sha256",
        "metadata",
        "created_at",
        "updated_at",
        "deleted_at"
      ]
    },
    {
      "name": "short_drama_settlements",
      "feature": "short-drama",
      "columns": [
        "job_id",
        "project_id",
        "user_id",
        "public_job_id",
        "billing_mode",
        "credits_charged",
        "cash_charged",
        "cost_amount",
        "ledger_reference",
        "pricing_snapshot",
        "created_at"
      ]
    },
    {
      "name": "voice_nest_slots",
      "feature": "voice",
      "columns": [
        "id",
        "user_id",
        "slot_type",
        "status",
        "voice_id",
        "price",
        "purchased_at",
        "used_at",
        "created_at",
        "purchase_request_id"
      ]
    },
    {
      "name": "voice_clone_licenses",
      "feature": "voice",
      "columns": [
        "id",
        "license_key",
        "status",
        "user_id",
        "speaker_id",
        "voice_type",
        "voice_name",
        "max_trainings",
        "used_trainings",
        "created_at",
        "activated_at",
        "used_at",
        "updated_at"
      ]
    },
    {
      "name": "user_voices",
      "feature": "voice",
      "columns": [
        "id",
        "user_id",
        "voice_type",
        "voice_name",
        "speaker_id",
        "language",
        "source_info",
        "is_active",
        "created_at",
        "updated_at"
      ]
    },
    {
      "name": "voice_nest_price_versions",
      "feature": "voice",
      "columns": [
        "id",
        "version",
        "unit_price_cash",
        "currency",
        "status",
        "effective_at",
        "metadata",
        "created_by",
        "created_at",
        "updated_at"
      ]
    },
    {
      "name": "voice_nest_purchase_requests",
      "feature": "voice",
      "columns": [
        "id",
        "user_id",
        "idempotency_key",
        "request_payload",
        "price_version_id",
        "price_version",
        "unit_price_cash",
        "quantity",
        "total_price_cash",
        "wallet_operation_id",
        "wallet_result",
        "slot_ids",
        "status",
        "created_at",
        "completed_at"
      ]
    },
    {
      "name": "voice_training_authorization_jobs",
      "feature": "voice",
      "columns": [
        "id",
        "user_id",
        "job_key",
        "operation_kind",
        "request_fingerprint",
        "license_id",
        "reserved_used_before",
        "reserved_used_after",
        "max_trainings",
        "status",
        "provider_speaker_id",
        "voice_id",
        "result_payload",
        "release_reason",
        "provider_call_started_at",
        "provider_last_checked_at",
        "provider_last_status",
        "reconciliation_reason",
        "created_at",
        "reserved_at",
        "completed_at",
        "released_at",
        "updated_at"
      ]
    },
    {
      "name": "voice_generation_requests",
      "feature": "voice",
      "columns": [
        "id",
        "request_id",
        "user_id",
        "client_request_id",
        "phase",
        "payload_fingerprint",
        "model_id",
        "billing_idempotency_key",
        "quoted_credits",
        "charge_credits",
        "refunded_credits",
        "billing_exempt",
        "state",
        "wallet_operation_id",
        "refund_scopes",
        "asset_id",
        "generation_id",
        "provider_task_id",
        "response",
        "error",
        "price_snapshot",
        "metadata",
        "started_at",
        "updated_at",
        "completed_at",
        "refunded_at"
      ]
    },
    {
      "name": "video_models",
      "feature": "video-channel-health",
      "columns": [
        "id",
        "name",
        "protocol_type",
        "is_active",
        "is_hidden",
        "icon_url"
      ]
    },
    {
      "name": "video_channel_health",
      "feature": "video-channel-health",
      "columns": [
        "channel_id",
        "is_healthy",
        "consecutive_failures",
        "last_success_at",
        "last_fail_at",
        "updated_at",
        "health_protocol_version",
        "verification_state",
        "verified_at",
        "verification_evidence"
      ]
    },
    {
      "name": "video_tasks",
      "feature": "video-terminal",
      "columns": [
        "id",
        "user_id",
        "model_id",
        "task_label",
        "batch_id",
        "batch_topic",
        "card_index",
        "prompt",
        "first_frame_url",
        "last_frame_url",
        "reference_image_url",
        "aspect_ratio",
        "resolution",
        "duration_seconds",
        "status",
        "task_id_external",
        "content_url",
        "error_message",
        "price_charged",
        "completed_at",
        "storage_url",
        "video_url",
        "needs_proxy",
        "client_request_id",
        "request_fingerprint",
        "billing_price_yuan",
        "billing_cost_price_yuan",
        "billing_unit",
        "billing_quantity",
        "billing_state",
        "billing_operation_id",
        "billing_idempotency_key",
        "provider_result_url",
        "explicitly_free",
        "billing_exempt",
        "submission_error_code",
        "routing_snapshot",
        "routing_snapshot_hash",
        "routing_snapshot_version",
        "request_snapshot",
        "request_snapshot_hash",
        "request_snapshot_version",
        "provider_dispatch_receipt",
        "provider_submission_receipt",
        "provider_dispatch_started_at",
        "provider_acknowledged_at",
        "provider_reconciliation_state",
        "history_hidden_at",
        "source_expired_at",
        "provider_asset_preparation"
      ]
    },
    {
      "name": "digital_human_long_jobs",
      "feature": "digital-human-long-history",
      "columns": [
        "id",
        "user_id",
        "state",
        "billing_state",
        "history_hidden_at",
        "created_at"
      ]
    },
    {
      "name": "payment_orders",
      "feature": "payment",
      "columns": [
        "id",
        "user_id",
        "trade_order_id",
        "amount",
        "payment_provider",
        "status",
        "type",
        "credits_amount",
        "paid_at",
        "provider_trade_order_id",
        "provider_transaction_id",
        "provider_paid_amount",
        "provider_confirmed_at",
        "refund_attempt_id",
        "provider_refund_id",
        "provider_refund_amount",
        "provider_refund_status",
        "refunded_at"
      ]
    },
    {
      "name": "payment_refund_attempts",
      "feature": "payment-refund-exactly-once",
      "columns": [
        "attempt_id",
        "trade_order_id",
        "user_id",
        "admin_user_id",
        "idempotency_key",
        "request_fingerprint",
        "reason",
        "state",
        "order_type",
        "payment_provider",
        "paid_amount",
        "wallet_amount",
        "wallet_operation_id",
        "release_operation_id",
        "lease_owner",
        "lease_token",
        "lease_until",
        "provider_call_started_at",
        "provider_refund_id",
        "provider_trade_order_id",
        "provider_refund_amount",
        "provider_status",
        "provider_response",
        "created_at",
        "updated_at",
        "completed_at",
        "released_at"
      ]
    },
    {
      "name": "canvas_documents",
      "feature": "canvas",
      "columns": [
        "id",
        "owner_id",
        "name",
        "revision",
        "document",
        "deleted",
        "created_at",
        "updated_at"
      ]
    },
    {
      "name": "canvas_document_requests",
      "feature": "canvas",
      "columns": [
        "owner_id",
        "idempotency_key",
        "operation",
        "request_hash",
        "canvas_id",
        "response_revision",
        "created_at"
      ]
    },
    {
      "name": "platform_settings",
      "feature": "manju-config-storage",
      "columns": [
        "setting_key",
        "setting_value",
        "updated_at"
      ]
    },
    {
      "name": "manju_config_revisions",
      "feature": "manju-config",
      "columns": [
        "id",
        "environment",
        "domain",
        "version",
        "status",
        "payload",
        "payload_hash",
        "schema_version",
        "parent_revision_id",
        "created_by",
        "created_at",
        "updated_at",
        "published_at"
      ]
    },
    {
      "name": "manju_config_releases",
      "feature": "manju-config",
      "columns": [
        "id",
        "environment",
        "domain",
        "release_number",
        "revision_id",
        "previous_release_id",
        "release_kind",
        "rollback_of_release_id",
        "etag",
        "released_by",
        "created_at"
      ]
    },
    {
      "name": "manju_config_active",
      "feature": "manju-config",
      "columns": [
        "environment",
        "domain",
        "active_release_id",
        "active_revision_id",
        "etag",
        "updated_by",
        "updated_at"
      ]
    },
    {
      "name": "manju_config_audit",
      "feature": "manju-config",
      "columns": [
        "id",
        "action",
        "environment",
        "domain",
        "revision_id",
        "release_id",
        "previous_release_id",
        "actor_id",
        "detail",
        "created_at"
      ]
    },
    {
      "name": "manju_config_storage_state",
      "feature": "manju-config-storage",
      "columns": [
        "environment",
        "domain",
        "state",
        "generation",
        "compat_setting_key",
        "compat_storage_revision",
        "compat_active_release_id",
        "compat_active_revision_id",
        "compat_payload_hash",
        "native_active_release_id",
        "native_active_revision_id",
        "native_payload_hash",
        "cutover_at",
        "cutover_by",
        "last_verified_at",
        "created_at",
        "updated_at"
      ]
    },
    {
      "name": "skill_packages",
      "feature": "skill-runtime",
      "columns": [
        "id",
        "slug",
        "display_name",
        "summary",
        "origin",
        "visibility",
        "runtime_kind",
        "lifecycle",
        "active_version_id",
        "latest_version_number",
        "metadata",
        "created_by",
        "updated_by",
        "created_at",
        "updated_at"
      ]
    },
    {
      "name": "skill_versions",
      "feature": "skill-runtime",
      "columns": [
        "id",
        "package_id",
        "version_number",
        "semver",
        "status",
        "payload",
        "payload_hash",
        "schema_version",
        "parent_version_id",
        "created_by",
        "updated_by",
        "created_at",
        "updated_at",
        "published_at"
      ]
    },
    {
      "name": "skill_secret_bindings",
      "feature": "skill-runtime",
      "columns": [
        "id",
        "package_id",
        "environment",
        "secret_name",
        "secret_ref",
        "binding_status",
        "created_by",
        "updated_by",
        "created_at",
        "updated_at"
      ]
    },
    {
      "name": "agent_skill_installations",
      "feature": "skill-runtime",
      "columns": [
        "agent_id",
        "package_id",
        "version_id",
        "enabled",
        "priority",
        "install_config",
        "installed_by",
        "created_at",
        "updated_at"
      ]
    },
    {
      "name": "user_skill_installations",
      "feature": "skill-runtime",
      "columns": [
        "user_id",
        "package_id",
        "version_id",
        "enabled",
        "priority",
        "install_config",
        "installed_by",
        "created_at",
        "updated_at"
      ]
    },
    {
      "name": "skill_invocations",
      "feature": "skill-runtime",
      "columns": [
        "id",
        "user_id",
        "agent_id",
        "package_id",
        "version_id",
        "client_idempotency_key",
        "payload_fingerprint",
        "input",
        "state",
        "output",
        "error_code",
        "error_detail",
        "model_id",
        "billing_operation_id",
        "task_id",
        "provider_task_id",
        "asset_ids",
        "charged_credits",
        "charged_cash",
        "cost_snapshot",
        "created_at",
        "updated_at",
        "completed_at"
      ]
    },
    {
      "name": "skill_release_audit",
      "feature": "skill-runtime",
      "columns": [
        "id",
        "package_id",
        "version_id",
        "previous_version_id",
        "sequence",
        "action",
        "actor_id",
        "detail",
        "created_at"
      ]
    },
    {
      "name": "user_login_identifiers",
      "feature": "account-login-identity",
      "columns": [
        "identifier",
        "user_id"
      ]
    },
    {
      "name": "operation_flight_events",
      "feature": "platform-flight-recorder",
      "columns": [
        "id",
        "capture_sequence",
        "trace_id",
        "user_id",
        "username",
        "source",
        "domain",
        "operation",
        "phase",
        "outcome",
        "duration_ms",
        "http_status",
        "route",
        "error_code",
        "error_fingerprint",
        "summary",
        "metadata",
        "source_version",
        "build_id",
        "occurred_at",
        "created_at"
      ]
    },
    {
      "name": "member_activation_events",
      "feature": "member-lifecycle",
      "columns": [
        "id",
        "admin_id",
        "user_id",
        "member_status",
        "activation_method",
        "activation_reference",
        "activation_fee",
        "activation_note",
        "idempotency_key",
        "created_at"
      ]
    },
    {
      "name": "invitation_reward_grants",
      "feature": "invitation-reward-recipients",
      "columns": [
        "id",
        "invitation_record_id",
        "reward_stage",
        "status",
        "recipient_user_id",
        "eligibility_at",
        "credits",
        "cash_amount",
        "note",
        "drafted_at",
        "drafted_by",
        "sent_at",
        "sent_by",
        "send_request_key",
        "credit_operation_id",
        "cash_operation_id",
        "notification_id",
        "created_at",
        "updated_at",
        "package_assignment_id"
      ]
    },
    {
      "name": "offline_payment_receipts",
      "feature": "offline-payment-reconciliation",
      "columns": [
        "id",
        "user_id",
        "payment_channel",
        "business_type",
        "amount",
        "currency",
        "paid_at",
        "merchant_reference",
        "payer_reference_masked",
        "note",
        "status",
        "activation_event_id",
        "created_by",
        "idempotency_key",
        "created_at",
        "voided_at",
        "voided_by",
        "void_reason",
        "void_request_key"
      ]
    },
    {
      "name": "member_permission_profiles",
      "feature": "member-package-templates",
      "columns": [
        "profile_key",
        "version",
        "name",
        "description",
        "feature_navigation_keys",
        "agent_navigation_keys",
        "is_active",
        "created_at",
        "created_by",
        "membership_status",
        "duration_days",
        "credits",
        "cash_amount",
        "sort_order",
        "is_selectable",
        "change_request_key",
        "updated_at"
      ]
    },
    {
      "name": "member_permission_assignments",
      "feature": "member-permission-snapshots",
      "columns": [
        "user_id",
        "feature_navigation_keys",
        "agent_navigation_keys",
        "source_profile_key",
        "source_profile_version",
        "revision",
        "checksum",
        "source",
        "reason",
        "updated_by",
        "created_at",
        "updated_at"
      ]
    },
    {
      "name": "member_permission_events",
      "feature": "member-permission-audit",
      "columns": [
        "id",
        "user_id",
        "actor_id",
        "revision",
        "source",
        "request_key",
        "reason",
        "before_snapshot",
        "after_snapshot",
        "created_at"
      ]
    },
    {
      "name": "member_permission_resources",
      "feature": "member-permission-resource-catalog",
      "columns": [
        "resource_type",
        "resource_key",
        "label",
        "route",
        "description",
        "sort_order",
        "first_seen_at",
        "last_seen_at"
      ]
    },
    {
      "name": "member_package_assignments",
      "feature": "member-package-assignment",
      "columns": [
        "id",
        "user_id",
        "invitation_record_id",
        "profile_key",
        "profile_version",
        "package_name",
        "membership_status",
        "duration_days",
        "member_expires_at",
        "credits",
        "cash_amount",
        "feature_navigation_keys",
        "agent_navigation_keys",
        "permission_revision",
        "note",
        "assigned_by",
        "request_key",
        "credit_operation_id",
        "cash_operation_id",
        "notification_id",
        "created_at"
      ]
    },
    {
      "name": "member_package_automation_settings",
      "feature": "invited-registration-package-toggle",
      "columns": [
        "automation_key",
        "enabled",
        "profile_key",
        "revision",
        "configured_by",
        "last_request_key",
        "updated_at"
      ]
    },
    {
      "name": "member_package_automation_events",
      "feature": "invited-registration-package-toggle-audit",
      "columns": [
        "id",
        "automation_key",
        "revision",
        "enabled",
        "profile_key",
        "profile_version",
        "configured_by",
        "request_key",
        "created_at"
      ]
    },
    {
      "name": "member_package_automation_runs",
      "feature": "invited-registration-package-delivery-receipts",
      "columns": [
        "id",
        "invitation_record_id",
        "user_id",
        "profile_key",
        "profile_version",
        "status",
        "package_assignment_id",
        "result",
        "created_at"
      ]
    },
    {
      "name": "feishu_account_bindings",
      "feature": "feishu-per-actor-business-bridge",
      "columns": [
        "id",
        "tenant_key",
        "union_id",
        "user_id",
        "auth_session_id",
        "step_up_hash",
        "expires_at",
        "revoked_at",
        "created_at",
        "updated_at"
      ]
    },
    {
      "name": "feishu_bridge_nonces",
      "feature": "feishu-per-actor-business-bridge",
      "columns": [
        "nonce",
        "actor_hash",
        "expires_at",
        "created_at"
      ]
    },
    {
      "name": "feishu_export_jobs",
      "feature": "feishu-per-actor-business-bridge",
      "columns": [
        "id",
        "binding_id",
        "user_id",
        "request_key",
        "dataset",
        "criteria",
        "state",
        "row_count",
        "payload",
        "error_code",
        "expires_at",
        "lease_id",
        "lease_until",
        "created_at",
        "completed_at"
      ]
    },
    {
      "name": "feishu_bridge_audit",
      "feature": "feishu-per-actor-business-bridge",
      "columns": [
        "id",
        "actor_hash",
        "user_id",
        "operation",
        "resource_id",
        "outcome",
        "created_at"
      ]
    },
    {
      "name": "operation_fault_resolutions",
      "feature": "operating-review",
      "columns": [
        "fingerprint",
        "fixed_version",
        "fixed_at",
        "fixed_by"
      ]
    }
  ],
  "rpcs": [
    {
      "name": "read_admin_access_snapshot",
      "feature": "admin-access-authority",
      "arguments": [
        "p_user_id"
      ]
    },
    {
      "name": "register_invited_user_atomic",
      "feature": "registration",
      "arguments": [
        "p_email",
        "p_phone",
        "p_username",
        "p_password_hash",
        "p_display_name",
        "p_invitation_code",
        "p_session_id"
      ]
    },
    {
      "name": "issue_user_auth_session",
      "feature": "account-auth-sessions",
      "arguments": [
        "p_user_id",
        "p_session_id",
        "p_ip_hash",
        "p_user_agent_hash",
        "p_expires_at"
      ]
    },
    {
      "name": "revoke_user_auth_session",
      "feature": "account-auth-sessions",
      "arguments": [
        "p_user_id",
        "p_session_id",
        "p_reason"
      ]
    },
    {
      "name": "create_one_time_invitation_code",
      "feature": "single-use-invitation-registration",
      "arguments": [
        "p_user_id"
      ]
    },
    {
      "name": "set_member_activation_state_atomic",
      "feature": "member-lifecycle",
      "arguments": [
        "p_admin_id",
        "p_user_id",
        "p_member_status",
        "p_activation_method",
        "p_activation_reference",
        "p_activation_fee",
        "p_activation_note",
        "p_idempotency_key"
      ]
    },
    {
      "name": "assign_cami_to_user_atomic",
      "feature": "member-cami-assignment",
      "arguments": [
        "p_admin_id",
        "p_cami_id",
        "p_user_id",
        "p_idempotency_key"
      ]
    },
    {
      "name": "redeem_cami_membership_atomic",
      "feature": "member-cami-redemption",
      "arguments": [
        "p_user_id",
        "p_code",
        "p_idempotency_key"
      ]
    },
    {
      "name": "save_invitation_reward_decision_atomic",
      "feature": "invitation-reward-decision",
      "arguments": [
        "p_admin_id",
        "p_invitation_record_id",
        "p_reward_stage",
        "p_credits",
        "p_cash_amount",
        "p_note",
        "p_decision"
      ]
    },
    {
      "name": "send_invitation_reward_atomic",
      "feature": "invitation-reward-delivery",
      "arguments": [
        "p_admin_id",
        "p_invitation_record_id",
        "p_reward_stage",
        "p_idempotency_key"
      ]
    },
    {
      "name": "record_offline_payment_and_activate_member_atomic",
      "feature": "offline-payment-reconciliation",
      "arguments": [
        "p_admin_id",
        "p_user_id",
        "p_payment_channel",
        "p_business_type",
        "p_amount",
        "p_paid_at",
        "p_merchant_reference",
        "p_payer_reference_masked",
        "p_note",
        "p_idempotency_key"
      ]
    },
    {
      "name": "void_offline_payment_receipt_atomic",
      "feature": "offline-payment-reconciliation",
      "arguments": [
        "p_admin_id",
        "p_receipt_id",
        "p_void_reason",
        "p_idempotency_key"
      ]
    },
    {
      "name": "read_member_permission_snapshot",
      "feature": "member-permission-snapshots",
      "arguments": [
        "p_user_id"
      ]
    },
    {
      "name": "set_member_permissions_atomic",
      "feature": "member-permission-snapshots",
      "arguments": [
        "p_admin_id",
        "p_user_id",
        "p_feature_navigation_keys",
        "p_agent_navigation_keys",
        "p_expected_revision",
        "p_request_key",
        "p_reason",
        "p_source_profile_key",
        "p_source_profile_version"
      ]
    },
    {
      "name": "create_member_package_profile_version_atomic",
      "feature": "member-package-templates",
      "arguments": [
        "p_admin_id",
        "p_profile_key",
        "p_name",
        "p_description",
        "p_membership_status",
        "p_duration_days",
        "p_credits",
        "p_cash_amount",
        "p_feature_navigation_keys",
        "p_agent_navigation_keys",
        "p_request_key"
      ]
    },
    {
      "name": "assign_member_package_atomic",
      "feature": "member-package-assignment",
      "arguments": [
        "p_admin_id",
        "p_user_id",
        "p_invitation_record_id",
        "p_profile_key",
        "p_profile_version",
        "p_package_name",
        "p_membership_status",
        "p_duration_days",
        "p_credits",
        "p_cash_amount",
        "p_feature_navigation_keys",
        "p_agent_navigation_keys",
        "p_expected_permission_revision",
        "p_request_key",
        "p_note"
      ]
    },
    {
      "name": "set_invited_registration_package_automation_atomic",
      "feature": "invited-registration-package-toggle",
      "arguments": [
        "p_admin_id",
        "p_enabled",
        "p_request_key"
      ]
    },
    {
      "name": "enqueue_user_notification_once",
      "feature": "account-notification-delivery",
      "arguments": [
        "p_user_id",
        "p_type",
        "p_title",
        "p_content",
        "p_cami_code",
        "p_metadata"
      ]
    },
    {
      "name": "apply_wallet_operation_atomic",
      "feature": "wallet",
      "arguments": [
        "p_user_id",
        "p_operation_kind",
        "p_idempotency_key",
        "p_amount",
        "p_description",
        "p_metadata"
      ]
    },
    {
      "name": "claim_image_generation_request",
      "feature": "image-exactly-once",
      "arguments": [
        "p_record_id",
        "p_user_id",
        "p_user_hash",
        "p_client_idempotency_key",
        "p_client_trace_id",
        "p_payload_fingerprint"
      ]
    },
    {
      "name": "claim_image_generation_request_v2",
      "feature": "image-failure-history",
      "arguments": [
        "p_record_id",
        "p_user_id",
        "p_user_hash",
        "p_client_idempotency_key",
        "p_client_trace_id",
        "p_payload_fingerprint",
        "p_request_snapshot"
      ]
    },
    {
      "name": "reconcile_stale_image_generation_request_atomic",
      "feature": "image-failure-history",
      "arguments": [
        "p_record_id",
        "p_user_id",
        "p_stale_after_seconds"
      ]
    },
    {
      "name": "record_image_provider_dispatch_receipt_atomic",
      "feature": "image-provider-receipt",
      "arguments": [
        "p_record_id",
        "p_user_id",
        "p_client_trace_id",
        "p_payload_fingerprint",
        "p_receipt"
      ]
    },
    {
      "name": "record_image_provider_submission_receipt_atomic",
      "feature": "image-provider-receipt",
      "arguments": [
        "p_record_id",
        "p_user_id",
        "p_client_trace_id",
        "p_payload_fingerprint",
        "p_dispatch_receipt_sha256",
        "p_receipt"
      ]
    },
    {
      "name": "save_image_generation_request",
      "feature": "image-exactly-once",
      "arguments": [
        "p_record_id",
        "p_payload_fingerprint",
        "p_state",
        "p_response"
      ]
    },
    {
      "name": "finalize_image_generation_delivery",
      "feature": "image-exactly-once",
      "arguments": [
        "p_record_id",
        "p_user_id",
        "p_storage_key",
        "p_storage_provider",
        "p_file_name",
        "p_file_size",
        "p_content_type",
        "p_source",
        "p_meta"
      ]
    },
    {
      "name": "claim_short_drama_script_request_atomic",
      "feature": "general-script-history",
      "arguments": [
        "p_user_id",
        "p_client_request_id",
        "p_request_hash",
        "p_request_snapshot",
        "p_surface",
        "p_profile_id",
        "p_display_title"
      ]
    },
    {
      "name": "finalize_short_drama_script_request_atomic",
      "feature": "general-script-history",
      "arguments": [
        "p_user_id",
        "p_client_request_id",
        "p_request_hash",
        "p_state",
        "p_result_payload",
        "p_result_hash",
        "p_billing_snapshot",
        "p_display_title",
        "p_episode_count",
        "p_error_code",
        "p_error_message"
      ]
    },
    {
      "name": "short_drama_create_project",
      "feature": "short-drama",
      "arguments": [
        "p_user_id",
        "p_client_request_id",
        "p_request_hash",
        "p_title",
        "p_description",
        "p_project_type",
        "p_source_payload",
        "p_settings"
      ]
    },
    {
      "name": "short_drama_update_project",
      "feature": "short-drama",
      "arguments": [
        "p_user_id",
        "p_project_id",
        "p_expected_revision",
        "p_patch"
      ]
    },
    {
      "name": "short_drama_delete_project",
      "feature": "short-drama",
      "arguments": [
        "p_user_id",
        "p_project_id",
        "p_expected_revision"
      ]
    },
    {
      "name": "purchase_voice_nest_slots_atomic",
      "feature": "voice",
      "arguments": [
        "p_user_id",
        "p_quantity",
        "p_idempotency_key"
      ]
    },
    {
      "name": "reserve_voice_training_authorization_atomic",
      "feature": "voice",
      "arguments": [
        "p_user_id",
        "p_job_key",
        "p_operation_kind",
        "p_request_fingerprint"
      ]
    },
    {
      "name": "release_voice_training_authorization_atomic",
      "feature": "voice",
      "arguments": [
        "p_user_id",
        "p_job_key",
        "p_operation_kind",
        "p_request_fingerprint",
        "p_reason"
      ]
    },
    {
      "name": "finalize_voice_training_authorization_atomic",
      "feature": "voice",
      "arguments": [
        "p_user_id",
        "p_job_key",
        "p_operation_kind",
        "p_request_fingerprint",
        "p_speaker_id",
        "p_voice_name",
        "p_language",
        "p_source_info",
        "p_result_payload"
      ]
    },
    {
      "name": "mark_voice_training_provider_attempt_atomic",
      "feature": "voice",
      "arguments": [
        "p_user_id",
        "p_job_key",
        "p_operation_kind",
        "p_request_fingerprint",
        "p_provider_speaker_id",
        "p_lifecycle_status",
        "p_provider_status",
        "p_result_payload",
        "p_provider_call_started",
        "p_reconciliation_reason"
      ]
    },
    {
      "name": "release_voice_training_terminal_atomic",
      "feature": "voice",
      "arguments": [
        "p_user_id",
        "p_job_key",
        "p_operation_kind",
        "p_request_fingerprint",
        "p_terminal_kind",
        "p_reason"
      ]
    },
    {
      "name": "finalize_voice_training_ready_atomic",
      "feature": "voice",
      "arguments": [
        "p_user_id",
        "p_job_key",
        "p_operation_kind",
        "p_request_fingerprint",
        "p_speaker_id",
        "p_voice_name",
        "p_language",
        "p_source_info",
        "p_result_payload"
      ]
    },
    {
      "name": "begin_voice_generation_atomic",
      "feature": "voice",
      "arguments": [
        "p_request_id",
        "p_user_id",
        "p_client_request_id",
        "p_phase",
        "p_payload_fingerprint",
        "p_model_id",
        "p_billing_idempotency_key",
        "p_quoted_credits",
        "p_charge_credits",
        "p_billing_exempt",
        "p_price_snapshot",
        "p_metadata"
      ]
    },
    {
      "name": "finalize_voice_generation_atomic",
      "feature": "voice",
      "arguments": [
        "p_request_id",
        "p_user_id",
        "p_payload_fingerprint",
        "p_asset_id",
        "p_generation_id",
        "p_provider_task_id",
        "p_response",
        "p_metadata"
      ]
    },
    {
      "name": "refund_voice_generation_atomic",
      "feature": "voice",
      "arguments": [
        "p_request_id",
        "p_user_id",
        "p_payload_fingerprint",
        "p_refund_credits",
        "p_refund_scope",
        "p_refund_idempotency_key",
        "p_reason",
        "p_error",
        "p_terminal"
      ]
    },
    {
      "name": "reserve_video_generation_task_atomic",
      "feature": "video-terminal",
      "arguments": [
        "p_task_id",
        "p_user_id",
        "p_model_id",
        "p_client_request_id",
        "p_request_fingerprint",
        "p_billing_price_yuan",
        "p_billing_cost_price_yuan",
        "p_billing_unit",
        "p_billing_quantity",
        "p_explicitly_free",
        "p_billing_exempt",
        "p_provider_task_id",
        "p_task_label",
        "p_batch_id",
        "p_batch_topic",
        "p_card_index",
        "p_prompt",
        "p_first_frame_url",
        "p_last_frame_url",
        "p_reference_image_url",
        "p_aspect_ratio",
        "p_resolution",
        "p_duration_seconds",
        "p_content_url"
      ]
    },
    {
      "name": "reserve_video_generation_task_budget_atomic",
      "feature": "video-budget-reservation",
      "arguments": [
        "p_task_id",
        "p_user_id",
        "p_model_id",
        "p_client_request_id",
        "p_request_fingerprint",
        "p_billing_price_yuan",
        "p_billing_cost_price_yuan",
        "p_billing_unit",
        "p_billing_quantity",
        "p_explicitly_free",
        "p_billing_exempt",
        "p_provider_task_id",
        "p_task_label",
        "p_batch_id",
        "p_batch_topic",
        "p_card_index",
        "p_prompt",
        "p_first_frame_url",
        "p_last_frame_url",
        "p_reference_image_url",
        "p_aspect_ratio",
        "p_resolution",
        "p_duration_seconds",
        "p_content_url"
      ]
    },
    {
      "name": "reserve_queued_digital_video_task_budget_atomic",
      "feature": "video-budget-reservation",
      "arguments": [
        "p_task",
        "p_dispatch"
      ]
    },
    {
      "name": "persist_video_routing_snapshot_atomic",
      "feature": "video-routing-snapshot",
      "arguments": [
        "p_task_id",
        "p_user_id",
        "p_request_fingerprint",
        "p_routing_snapshot"
      ]
    },
    {
      "name": "reserve_video_generation_task_routing_atomic",
      "feature": "video-routing-snapshot",
      "arguments": [
        "p_task_id",
        "p_user_id",
        "p_model_id",
        "p_client_request_id",
        "p_request_fingerprint",
        "p_billing_price_yuan",
        "p_billing_cost_price_yuan",
        "p_billing_unit",
        "p_billing_quantity",
        "p_explicitly_free",
        "p_billing_exempt",
        "p_routing_snapshot",
        "p_provider_task_id",
        "p_task_label",
        "p_batch_id",
        "p_batch_topic",
        "p_card_index",
        "p_prompt",
        "p_first_frame_url",
        "p_last_frame_url",
        "p_reference_image_url",
        "p_aspect_ratio",
        "p_resolution",
        "p_duration_seconds",
        "p_content_url"
      ]
    },
    {
      "name": "reserve_queued_digital_video_task_routing_atomic",
      "feature": "video-routing-snapshot",
      "arguments": [
        "p_task",
        "p_dispatch",
        "p_routing_snapshot"
      ]
    },
    {
      "name": "persist_video_generation_request_snapshot_v1_atomic",
      "feature": "video-request-snapshot",
      "arguments": [
        "p_task_id",
        "p_user_id",
        "p_request_fingerprint",
        "p_request_snapshot",
        "p_request_snapshot_hash"
      ]
    },
    {
      "name": "reserve_video_generation_task_request_snapshot_v1_atomic",
      "feature": "video-request-snapshot",
      "arguments": [
        "p_task_id",
        "p_user_id",
        "p_model_id",
        "p_client_request_id",
        "p_request_fingerprint",
        "p_billing_price_yuan",
        "p_billing_cost_price_yuan",
        "p_billing_unit",
        "p_billing_quantity",
        "p_explicitly_free",
        "p_billing_exempt",
        "p_routing_snapshot",
        "p_request_snapshot",
        "p_request_snapshot_hash",
        "p_provider_task_id",
        "p_task_label",
        "p_batch_id",
        "p_batch_topic",
        "p_card_index",
        "p_prompt",
        "p_first_frame_url",
        "p_last_frame_url",
        "p_reference_image_url",
        "p_aspect_ratio",
        "p_resolution",
        "p_duration_seconds",
        "p_content_url"
      ]
    },
    {
      "name": "reserve_queued_digital_video_task_request_snapshot_v1_atomic",
      "feature": "video-request-snapshot",
      "arguments": [
        "p_task",
        "p_dispatch",
        "p_routing_snapshot",
        "p_request_snapshot",
        "p_request_snapshot_hash"
      ]
    },
    {
      "name": "record_video_provider_dispatch_receipt_atomic",
      "feature": "video-provider-receipt",
      "arguments": [
        "p_task_id",
        "p_user_id",
        "p_request_fingerprint",
        "p_receipt"
      ]
    },
    {
      "name": "record_video_provider_submission_receipt_atomic",
      "feature": "video-provider-receipt",
      "arguments": [
        "p_task_id",
        "p_user_id",
        "p_request_fingerprint",
        "p_outcome",
        "p_provider_task_id",
        "p_receipt"
      ]
    },
    {
      "name": "expire_video_submission_confirmations_atomic",
      "feature": "video-provider-reconciliation",
      "arguments": [
        "p_user_id",
        "p_timeout_seconds"
      ]
    },
    {
      "name": "bind_video_provider_task_atomic",
      "feature": "video-terminal",
      "arguments": [
        "p_task_id",
        "p_user_id",
        "p_request_fingerprint",
        "p_provider_task_id",
        "p_content_url"
      ]
    },
    {
      "name": "fail_video_generation_submission_atomic",
      "feature": "video-terminal",
      "arguments": [
        "p_task_id",
        "p_user_id",
        "p_request_fingerprint",
        "p_error_code",
        "p_error_message"
      ]
    },
    {
      "name": "finalize_video_generation_task_atomic",
      "feature": "video-terminal",
      "arguments": [
        "p_task_id",
        "p_user_id",
        "p_provider_task_id",
        "p_stable_storage_url",
        "p_billing_operation_id",
        "p_legacy_h3_settled"
      ]
    },
    {
      "name": "autodl_h3_finalize_video",
      "feature": "autodl-h3-revenue-audit",
      "arguments": [
        "p_job_id",
        "p_public_task_id",
        "p_video_task_internal_id",
        "p_user_id",
        "p_model_id",
        "p_upstream_task_id",
        "p_owner",
        "p_lease_token",
        "p_result_asset_url",
        "p_price_yuan",
        "p_cost_price",
        "p_response_ms"
      ]
    },
    {
      "name": "fulfill_payment_order_with_evidence_atomic",
      "feature": "payment",
      "arguments": [
        "p_trade_order_id",
        "p_provider",
        "p_provider_trade_order_id",
        "p_provider_transaction_id",
        "p_paid_amount"
      ]
    },
    {
      "name": "claim_payment_refund_attempt_atomic",
      "feature": "payment-refund-exactly-once",
      "arguments": [
        "p_attempt_id",
        "p_trade_order_id",
        "p_admin_user_id",
        "p_idempotency_key",
        "p_request_fingerprint",
        "p_reason",
        "p_lease_owner",
        "p_lease_seconds"
      ]
    },
    {
      "name": "mark_payment_refund_provider_started_atomic",
      "feature": "payment-refund-exactly-once",
      "arguments": [
        "p_attempt_id",
        "p_request_fingerprint",
        "p_lease_owner",
        "p_lease_token"
      ]
    },
    {
      "name": "finalize_payment_refund_attempt_atomic",
      "feature": "payment-refund-exactly-once",
      "arguments": [
        "p_attempt_id",
        "p_request_fingerprint",
        "p_lease_owner",
        "p_lease_token",
        "p_terminal_state",
        "p_provider_status",
        "p_provider_trade_order_id",
        "p_provider_refund_id",
        "p_provider_refund_amount",
        "p_provider_response"
      ]
    },
    {
      "name": "save_canvas_document_atomic",
      "feature": "canvas",
      "arguments": [
        "p_owner_id",
        "p_canvas_id",
        "p_expected_revision",
        "p_idempotency_key",
        "p_operation",
        "p_request_hash",
        "p_name",
        "p_document"
      ]
    },
    {
      "name": "delete_canvas_document_atomic",
      "feature": "canvas",
      "arguments": [
        "p_owner_id",
        "p_canvas_id",
        "p_expected_revision",
        "p_idempotency_key",
        "p_request_hash"
      ]
    },
    {
      "name": "claim_extraction_attempt_atomic",
      "feature": "extraction-exactly-once",
      "arguments": [
        "p_record_id",
        "p_user_id",
        "p_client_request_id",
        "p_request_kind",
        "p_payload_fingerprint"
      ]
    },
    {
      "name": "checkpoint_extraction_request_atomic",
      "feature": "extraction-failure-history",
      "arguments": [
        "p_record_id",
        "p_user_id",
        "p_payload_fingerprint",
        "p_request_snapshot"
      ]
    },
    {
      "name": "finalize_extraction_attempt_atomic",
      "feature": "extraction-exactly-once",
      "arguments": [
        "p_record_id",
        "p_payload_fingerprint",
        "p_state",
        "p_http_status",
        "p_response",
        "p_provider_task_id",
        "p_provider_evidence",
        "p_billing_evidence",
        "p_error_code",
        "p_error_message"
      ]
    },
    {
      "name": "list_extraction_attempts_for_reconciliation",
      "feature": "extraction-exactly-once",
      "arguments": [
        "p_limit"
      ]
    },
    {
      "name": "reconcile_extraction_attempt_atomic",
      "feature": "extraction-exactly-once",
      "arguments": [
        "p_record_id",
        "p_expected_updated_at",
        "p_actor_user_id",
        "p_target_state",
        "p_http_status",
        "p_response",
        "p_response_fingerprint",
        "p_provider_task_id",
        "p_provider_evidence",
        "p_billing_evidence",
        "p_error_code",
        "p_error_message",
        "p_reason"
      ]
    },
    {
      "name": "read_extraction_account_history",
      "feature": "user-content-retention",
      "arguments": [
        "p_user_id",
        "p_before",
        "p_before_id",
        "p_limit"
      ]
    },
    {
      "name": "mark_video_upstream_source_expired",
      "feature": "video-direct-delivery",
      "arguments": [
        "p_task_id",
        "p_user_id",
        "p_http_status"
      ]
    },
    {
      "name": "purge_expired_user_content",
      "feature": "user-content-retention",
      "arguments": [
        "p_conversation_days",
        "p_extraction_days",
        "p_limit"
      ]
    },
    {
      "name": "claim_llm_request_attempt_atomic",
      "feature": "llm-exactly-once",
      "arguments": [
        "p_record_id",
        "p_user_id",
        "p_client_request_id",
        "p_payload_fingerprint",
        "p_lease_owner",
        "p_lease_seconds"
      ]
    },
    {
      "name": "mark_llm_request_provider_started_atomic",
      "feature": "llm-exactly-once",
      "arguments": [
        "p_record_id",
        "p_payload_fingerprint",
        "p_lease_owner",
        "p_lease_token"
      ]
    },
    {
      "name": "finalize_llm_request_attempt_atomic",
      "feature": "llm-exactly-once",
      "arguments": [
        "p_record_id",
        "p_payload_fingerprint",
        "p_lease_owner",
        "p_lease_token",
        "p_state",
        "p_http_status",
        "p_response_headers",
        "p_response_body",
        "p_response_fingerprint",
        "p_result_reference",
        "p_error_code",
        "p_error_message"
      ]
    },
    {
      "name": "reconcile_llm_request_attempt_atomic",
      "feature": "llm-exactly-once",
      "arguments": [
        "p_record_id",
        "p_expected_attempt_no",
        "p_actor_user_id",
        "p_target_state",
        "p_reason",
        "p_http_status",
        "p_response_headers",
        "p_response_body",
        "p_response_fingerprint",
        "p_result_reference"
      ]
    },
    {
      "name": "hide_digital_human_long_history_item",
      "feature": "digital-human-long-history",
      "arguments": [
        "p_user_id",
        "p_parent_id"
      ]
    },
    {
      "name": "save_manju_config_draft",
      "feature": "manju-config",
      "arguments": [
        "p_environment",
        "p_domain",
        "p_payload",
        "p_payload_hash",
        "p_schema_version",
        "p_revision_id",
        "p_expected_updated_at",
        "p_actor_id"
      ]
    },
    {
      "name": "publish_manju_config_revision",
      "feature": "manju-config",
      "arguments": [
        "p_revision_id",
        "p_expected_active_release_id",
        "p_actor_id"
      ]
    },
    {
      "name": "rollback_manju_config_release",
      "feature": "manju-config",
      "arguments": [
        "p_environment",
        "p_domain",
        "p_target_release_id",
        "p_expected_active_release_id",
        "p_actor_id"
      ]
    },
    {
      "name": "commit_manju_config_compat_envelope",
      "feature": "manju-config-storage",
      "arguments": [
        "p_environment",
        "p_domain",
        "p_expected_generation",
        "p_expected_storage_revision",
        "p_envelope"
      ]
    },
    {
      "name": "reconcile_manju_config_storage_to_compat",
      "feature": "manju-config-storage",
      "arguments": [
        "p_environment",
        "p_domain",
        "p_expected_generation",
        "p_expected_compat_storage_revision",
        "p_expected_compat_active_release_id",
        "p_expected_compat_active_revision_id",
        "p_expected_compat_payload_hash",
        "p_expected_native_active_release_id",
        "p_expected_native_active_revision_id",
        "p_expected_native_payload_hash",
        "p_allow_payload_divergence",
        "p_actor_id"
      ]
    },
    {
      "name": "reconcile_manju_config_storage_to_native",
      "feature": "manju-config-storage",
      "arguments": [
        "p_environment",
        "p_domain",
        "p_expected_generation",
        "p_expected_native_active_release_id",
        "p_expected_native_active_revision_id",
        "p_expected_native_payload_hash",
        "p_actor_id"
      ]
    },
    {
      "name": "cutover_manju_config_storage",
      "feature": "manju-config-storage",
      "arguments": [
        "p_environment",
        "p_domain",
        "p_expected_generation",
        "p_expected_compat_storage_revision",
        "p_expected_compat_active_release_id",
        "p_expected_compat_active_revision_id",
        "p_expected_compat_payload_hash",
        "p_expected_native_active_release_id",
        "p_expected_native_active_revision_id",
        "p_expected_native_payload_hash",
        "p_actor_id"
      ]
    },
    {
      "name": "save_skill_package_draft",
      "feature": "skill-runtime",
      "arguments": [
        "p_slug",
        "p_display_name",
        "p_summary",
        "p_origin",
        "p_visibility",
        "p_runtime_kind",
        "p_payload",
        "p_payload_hash",
        "p_semver",
        "p_schema_version",
        "p_metadata",
        "p_package_id",
        "p_version_id",
        "p_expected_updated_at",
        "p_actor_id"
      ]
    },
    {
      "name": "publish_skill_version",
      "feature": "skill-runtime",
      "arguments": [
        "p_version_id",
        "p_expected_active_version_id",
        "p_actor_id"
      ]
    },
    {
      "name": "rollback_skill_package_version",
      "feature": "skill-runtime",
      "arguments": [
        "p_package_id",
        "p_target_version_id",
        "p_expected_active_version_id",
        "p_actor_id"
      ]
    },
    {
      "name": "replace_agent_skill_installations",
      "feature": "skill-runtime",
      "arguments": [
        "p_agent_id",
        "p_installations",
        "p_actor_id"
      ]
    },
    {
      "name": "replace_user_skill_installations",
      "feature": "skill-runtime",
      "arguments": [
        "p_user_id",
        "p_installations",
        "p_actor_id"
      ]
    },
    {
      "name": "claim_skill_invocation",
      "feature": "skill-runtime",
      "arguments": [
        "p_invocation_id",
        "p_user_id",
        "p_agent_id",
        "p_package_id",
        "p_version_id",
        "p_client_idempotency_key",
        "p_payload_fingerprint",
        "p_input",
        "p_model_id",
        "p_billing_operation_id",
        "p_task_id"
      ]
    },
    {
      "name": "complete_skill_invocation",
      "feature": "skill-runtime",
      "arguments": [
        "p_invocation_id",
        "p_payload_fingerprint",
        "p_output",
        "p_model_id",
        "p_billing_operation_id",
        "p_task_id",
        "p_provider_task_id",
        "p_asset_ids",
        "p_charged_credits",
        "p_charged_cash",
        "p_cost_snapshot"
      ]
    },
    {
      "name": "fail_skill_invocation",
      "feature": "skill-runtime",
      "arguments": [
        "p_invocation_id",
        "p_payload_fingerprint",
        "p_failure_kind",
        "p_error_code",
        "p_error_detail",
        "p_billing_operation_id",
        "p_task_id"
      ]
    },
    {
      "name": "update_video_model_configuration_atomic",
      "feature": "video-model-configuration",
      "arguments": [
        "p_model_id",
        "p_expected",
        "p_updates"
      ]
    },
    {
      "name": "read_white_label_admin_state",
      "feature": "white-label-draft-control-plane",
      "arguments": []
    },
    {
      "name": "save_white_label_draft_atomic",
      "feature": "white-label-draft-control-plane",
      "arguments": [
        "p_profile_id",
        "p_expected_revision",
        "p_brand_name",
        "p_brand_short_name",
        "p_contact_name",
        "p_contact_wechat",
        "p_contact_phone",
        "p_contact_email",
        "p_requested_hostname",
        "p_ascii_hostname",
        "p_unicode_hostname",
        "p_expected_txt_name",
        "p_verification_token_hash",
        "p_verification_token_hint",
        "p_actor_id",
        "p_request_key"
      ]
    },
    {
      "name": "save_white_label_draft_v2_atomic",
      "feature": "white-label-runtime-publication",
      "arguments": [
        "p_profile_id",
        "p_expected_revision",
        "p_brand_name",
        "p_brand_short_name",
        "p_contact_name",
        "p_contact_wechat",
        "p_contact_phone",
        "p_contact_email",
        "p_requested_hostname",
        "p_ascii_hostname",
        "p_unicode_hostname",
        "p_expected_txt_name",
        "p_verification_token_hash",
        "p_verification_token_hint",
        "p_brand_slogan",
        "p_brand_description",
        "p_asset_ids",
        "p_actor_id",
        "p_request_key"
      ]
    },
    {
      "name": "register_white_label_asset_atomic",
      "feature": "white-label-runtime-assets",
      "arguments": [
        "p_profile_id",
        "p_expected_revision",
        "p_purpose",
        "p_storage_provider",
        "p_storage_key",
        "p_sha256",
        "p_mime_type",
        "p_bytes",
        "p_width",
        "p_height",
        "p_actor_id",
        "p_request_key"
      ]
    },
    {
      "name": "publish_white_label_draft_atomic",
      "feature": "white-label-runtime-publication",
      "arguments": [
        "p_profile_id",
        "p_expected_revision",
        "p_actor_id",
        "p_request_key"
      ]
    },
    {
      "name": "read_published_white_label_brand",
      "feature": "white-label-runtime-publication",
      "arguments": [
        "p_hostname"
      ]
    },
    {
      "name": "read_published_white_label_asset",
      "feature": "white-label-runtime-assets",
      "arguments": [
        "p_hostname",
        "p_release_id",
        "p_asset_id"
      ]
    },
    {
      "name": "record_white_label_domain_verification",
      "feature": "white-label-domain-verification",
      "arguments": [
        "p_profile_id",
        "p_expected_revision",
        "p_passed",
        "p_observed_values_hash",
        "p_evidence_sha256",
        "p_resolver_name",
        "p_error_code",
        "p_actor_id",
        "p_request_key"
      ]
    },
    {
      "name": "register_video_reference_asset_guard_v1",
      "feature": "video-reference-asset-cleanup",
      "arguments": [
        "p_asset_ref",
        "p_user_file_id",
        "p_storage_key",
        "p_storage_provider",
        "p_user_id",
        "p_source",
        "p_file_category",
        "p_upload_session"
      ]
    },
    {
      "name": "claim_video_reference_asset_cleanup_v1",
      "feature": "video-reference-asset-cleanup",
      "arguments": [
        "p_asset_ref",
        "p_user_file_id",
        "p_storage_key",
        "p_storage_provider",
        "p_user_id",
        "p_source",
        "p_file_category",
        "p_upload_session"
      ]
    },
    {
      "name": "mark_video_reference_asset_object_deleted_v1",
      "feature": "video-reference-asset-cleanup",
      "arguments": [
        "p_asset_ref",
        "p_user_id"
      ]
    },
    {
      "name": "complete_video_reference_asset_cleanup_v1",
      "feature": "video-reference-asset-cleanup",
      "arguments": [
        "p_asset_ref",
        "p_user_file_id",
        "p_storage_key",
        "p_storage_provider",
        "p_user_id",
        "p_source"
      ]
    },
    {
      "name": "record_video_reference_asset_cleanup_failure_v1",
      "feature": "video-reference-asset-cleanup",
      "arguments": [
        "p_asset_ref",
        "p_user_id",
        "p_error_code"
      ]
    },
    {
      "name": "apply_agent_reorder_cas_v1",
      "feature": "shared-agent-batch-cas",
      "arguments": [
        "p_entries"
      ]
    },
    {
      "name": "apply_coze_agent_import_cas_v1",
      "feature": "shared-agent-batch-cas",
      "arguments": [
        "p_entries"
      ]
    },
    {
      "name": "finalize_image_provider_delivery",
      "feature": "image-exactly-once",
      "arguments": [
        "p_record_id",
        "p_user_id",
        "p_provider_url"
      ]
    },
    {
      "name": "mark_image_provider_source_expired",
      "feature": "image-exactly-once",
      "arguments": [
        "p_record_id",
        "p_user_id",
        "p_provider_url"
      ]
    },
    {
      "name": "autodl_h3_provider_delivery_v1_ready",
      "feature": "autodl-h3-revenue-audit",
      "arguments": []
    },
    {
      "name": "autodl_h3_finalize_video_provider_url",
      "feature": "autodl-h3-revenue-audit",
      "arguments": [
        "p_job_id",
        "p_public_task_id",
        "p_video_task_internal_id",
        "p_user_id",
        "p_model_id",
        "p_upstream_task_id",
        "p_owner",
        "p_lease_token",
        "p_result_asset_url",
        "p_price_yuan",
        "p_cost_price",
        "p_response_ms"
      ]
    },
    {
      "name": "complete_image_ephemeral_delivery",
      "feature": "image-exactly-once",
      "arguments": [
        "p_record_id",
        "p_user_id",
        "p_client_trace_id",
        "p_payload_fingerprint",
        "p_dispatch_receipt_sha256",
        "p_submission_receipt_sha256",
        "p_billing_reference_id",
        "p_metadata"
      ]
    },
    {
      "name": "publish_image_model_validation_receipt",
      "feature": "admin-image-publication",
      "arguments": [
        "p_validation_id",
        "p_user_id",
        "p_configuration_hash",
        "p_model_snapshot_hash",
        "p_expected_active",
        "p_expected_hidden",
        "p_verified_key",
        "p_verified_size",
        "p_verified_type",
        "p_evidence"
      ]
    },
    {
      "name": "stage_model_pool_candidate_with_credentials_atomic",
      "feature": "atomic-model-configuration",
      "arguments": [
        "p_actor_id",
        "p_request_id",
        "p_request_payload",
        "p_snapshot",
        "p_snapshot_sha256",
        "p_validation_result",
        "p_status",
        "p_change_note",
        "p_parent_release_id",
        "p_credential_changes"
      ]
    },
    {
      "name": "read_platform_model_pending_credential_metadata",
      "feature": "atomic-model-configuration",
      "arguments": [
        "p_release_id"
      ]
    },
    {
      "name": "read_platform_model_mutation_receipt",
      "feature": "atomic-model-configuration",
      "arguments": [
        "p_actor_id",
        "p_request_id",
        "p_request_payload"
      ]
    },
    {
      "name": "claim_gaorui_provider_person_asset_v1",
      "feature": "gaorui-person-reference-assets",
      "arguments": [
        "p_scope_key",
        "p_scope",
        "p_claim_token",
        "p_budget_authorization_id",
        "p_maximum_charge_cny"
      ]
    },
    {
      "name": "settle_gaorui_provider_person_asset_v1",
      "feature": "gaorui-person-reference-assets",
      "arguments": [
        "p_scope_key",
        "p_claim_token",
        "p_state",
        "p_result",
        "p_error_code"
      ]
    },
    {
      "name": "read_gaorui_person_asset_preflight_v1",
      "feature": "digital-human-asset-preflight",
      "arguments": [
        "p_user_id",
        "p_owned_asset_id",
        "p_model_id",
        "p_provider_origin",
        "p_credential_binding_fingerprint"
      ]
    },
    {
      "name": "agent_catalog_canonical_json_v1",
      "feature": "agent-catalog-publication",
      "arguments": [
        "p_value"
      ]
    },
    {
      "name": "agent_catalog_number_v1",
      "feature": "agent-catalog-publication",
      "arguments": [
        "p_number"
      ]
    },
    {
      "name": "agent_catalog_projection_v1",
      "feature": "agent-catalog-publication",
      "arguments": [
        "p_agent"
      ]
    },
    {
      "name": "agent_catalog_utf16_v1",
      "feature": "agent-catalog-publication",
      "arguments": [
        "p_text"
      ]
    },
    {
      "name": "apply_agent_catalog_publication_v1",
      "feature": "agent-catalog-publication",
      "arguments": [
        "p_actor",
        "p_step_hash",
        "p_plan",
        "p_fields",
        "p_expected_row_hash",
        "p_model_proof"
      ]
    },
    {
      "name": "lock_agent_catalog_publication_owner_v1",
      "feature": "agent-catalog-publication",
      "arguments": [
        "p_actor",
        "p_step_hash",
        "p_self_use"
      ]
    },
    {
      "name": "read_agent_catalog_model_guard_v1",
      "feature": "agent-catalog-publication",
      "arguments": [
        "p_model_id"
      ]
    },
    {
      "name": "read_agent_catalog_publication_index_v1",
      "feature": "agent-catalog-publication",
      "arguments": [
        "p_actor",
        "p_step_hash"
      ]
    },
    {
      "name": "read_agent_catalog_publication_v1",
      "feature": "agent-catalog-publication",
      "arguments": [
        "p_agent_id"
      ]
    },
    {
      "name": "activate_reviewed_deepseek_history_v1",
      "feature": "reviewed-text-history",
      "arguments": [
        "p_actor",
        "p_step_hash",
        "p_model_id",
        "p_agent_id",
        "p_configuration_hash",
        "p_expected_row_version"
      ]
    },
    {
      "name": "lock_reviewed_deepseek_history_v1",
      "feature": "reviewed-text-history",
      "arguments": [
        "p_actor",
        "p_model_id",
        "p_agent_id",
        "p_configuration_hash",
        "p_row_version"
      ]
    },
    {
      "name": "lock_reviewed_text_activation_owner_v1",
      "feature": "reviewed-text-history",
      "arguments": [
        "p_actor",
        "p_step_hash"
      ]
    },
    {
      "name": "claim_feishu_export",
      "feature": "feishu-per-actor-business-bridge",
      "arguments": [
        "p_binding",
        "p_user",
        "p_key",
        "p_dataset",
        "p_criteria"
      ]
    },
    {
      "name": "maintain_feishu_bridge",
      "feature": "feishu-per-actor-business-bridge",
      "arguments": []
    },
    {
      "name": "feishu_business_snapshot",
      "feature": "feishu-per-actor-business-bridge",
      "arguments": [
        "p_dataset",
        "p_start",
        "p_end",
        "p_roster"
      ]
    },
    {
      "name": "review_cards",
      "feature": "operating-review",
      "arguments": [
        "p_members",
        "p_all",
        "p_q"
      ]
    },
    {
      "name": "review_orders",
      "feature": "operating-review",
      "arguments": [
        "p_members",
        "p_q"
      ]
    },
    {
      "name": "review_jobs",
      "feature": "operating-review",
      "arguments": [
        "p_members",
        "p_start",
        "p_end",
        "p_finance",
        "p_models",
        "p_q",
        "p_live"
      ]
    },
    {
      "name": "review_faults",
      "feature": "operating-review",
      "arguments": [
        "p_start",
        "p_end",
        "p_refs",
        "p_finance"
      ]
    },
    {
      "name": "review_receipts",
      "feature": "operating-review",
      "arguments": [
        "p_members",
        "p_q"
      ]
    },
    {
      "name": "review_retention",
      "feature": "operating-review",
      "arguments": [
        "p_members",
        "p_start",
        "p_end"
      ]
    },
    {
      "name": "review_resolve",
      "feature": "operating-review",
      "arguments": [
        "p_signature",
        "p_seen",
        "p_version",
        "p_actor"
      ]
    }
  ],
  "forbiddenRpcs": [
    {
      "name": "fulfill_payment_order_atomic",
      "reason": "legacy payment fulfillment does not require provider transaction evidence"
    },
    {
      "name": "publish_platform_configuration_release_before_pending_credentials",
      "reason": "internal publisher must only be called through credential CAS wrapper"
    },
    {
      "name": "publish_platform_configuration_release_before_pending_credentia",
      "reason": "actual PostgreSQL identifier for the internal publisher; only credential CAS wrapper may invoke it"
    }
  ],
  "rollbackArtifacts": [
    {
      "forwardMigration": "supabase/migrations/20261012014000_video_snapshot_dependency_execute.sql",
      "rollback": "supabase/rollbacks/20261012014000_video_snapshot_dependency_execute.rollback.sql",
      "rollbackSha256": "27ad969eda58ff8848ec444cada1e1a74472840a33eec9d80f5bf2790e9c9305",
      "mode": "forward-repair-only",
      "preserves": [
        "video_tasks",
        "reserve_video_generation_task_routing_atomic",
        "reserve_queued_digital_video_task_routing_atomic",
        "supabase_migrations.schema_migrations:20261012014000"
      ],
      "blocksWhen": [
        "reviewed pre-migration ACL identity is unavailable"
      ]
    },
    {
      "forwardMigration": "supabase/migrations/20261009053000_platform_brand_contact_qr.sql",
      "rollback": "supabase/rollbacks/20261009053000_platform_brand_contact_qr.rollback.sql",
      "mode": "guarded-semantic-revert",
      "preserves": [
        "platform_brand_profiles",
        "platform_brand_revisions",
        "platform_brand_assets",
        "platform_brand_revision_assets",
        "platform_brand_events"
      ],
      "blocksWhen": [
        "platform_brand_revisions.snapshot.contact exists",
        "platform_brand_revisions.snapshot.assetIds references contact_wechat_qr_primary or contact_wechat_qr_secondary",
        "platform_brand_assets contains either contact WeChat QR purpose",
        "platform_brand_revision_assets contains either contact WeChat QR purpose"
      ]
    },
    {
      "forwardMigration": "supabase/migrations/20261010132000_video_snapshot_function_owner_alignment.sql",
      "rollback": "supabase/rollbacks/20261010132000_video_snapshot_function_owner_alignment.rollback.sql",
      "mode": "forward-repair-only",
      "preserves": [
        "video_tasks",
        "persist_video_generation_request_snapshot_v1_atomic",
        "reserve_video_generation_task_request_snapshot_v1_atomic",
        "reserve_queued_digital_video_task_request_snapshot_v1_atomic",
        "supabase_migrations.schema_migrations:20261010132000"
      ],
      "blocksWhen": [
        "function owner differs from public.video_tasks owner",
        "SECURITY DEFINER or search_path differs from the release contract",
        "direct or effective EXECUTE is available to a non-owner role other than service_role"
      ]
    },
    {
      "forwardMigration": "supabase/migrations/20261010133000_image_provider_dispatch_receipts.sql",
      "rollback": "supabase/rollbacks/20261010133000_image_provider_dispatch_receipts.rollback.sql",
      "rollbackSha256": "14195658c6a43ac836a8617effb6eccb75fdca1cb0880e01fd61e6aaf45669ea",
      "mode": "forward-repair-only",
      "preserves": [
        "image_generation_requests.provider_dispatch_receipt",
        "image_generation_requests.provider_submission_receipt",
        "record_image_provider_dispatch_receipt_atomic",
        "record_image_provider_submission_receipt_atomic",
        "reconcile_stale_image_generation_request_atomic",
        "supabase_migrations.schema_migrations:20261010133000"
      ],
      "blocksWhen": [
        "provider receipt columns or receipt-order constraint are absent",
        "receipt-aware stale reconciliation semantics are absent",
        "function owner, SECURITY DEFINER or search_path differs from the release contract",
        "direct or effective EXECUTE differs from the service-role-only and owner-only helper contract"
      ]
    },
    {
      "forwardMigration": "supabase/migrations/20261010134000_video_provider_request_projection.sql",
      "rollback": "supabase/rollbacks/20261010134000_video_provider_request_projection.rollback.sql",
      "rollbackSha256": "87cf610bc8d089f0f88ea7704d1ac90d6f6d00ca32a9a383ad672dde067ce3b0",
      "mode": "forward-repair-only",
      "preserves": [
        "video_tasks.provider_dispatch_receipt",
        "video_tasks.provider_submission_receipt",
        "record_video_provider_dispatch_receipt_atomic",
        "record_video_provider_submission_receipt_atomic",
        "supabase_migrations.schema_migrations:20261010134000"
      ],
      "blocksWhen": [
        "ordered dispatch identity or duplicate wire-body conflict semantics are absent",
        "submission receipt is not bound to V2 dispatch hashes, identities and attempt count",
        "function owner, SECURITY DEFINER or search_path differs from the release contract",
        "direct or effective EXECUTE is available to a non-owner role other than service_role"
      ]
    },
    {
      "forwardMigration": "supabase/migrations/20261012010000_image_provider_delivery.sql",
      "mode": "forward-repair-only-after-activation",
      "preserves": [
        "image_generation_requests",
        "autodl_h3_jobs",
        "autodl_h3_settlements",
        "video_tasks",
        "wallet_operations",
        "cash_transactions",
        "revenue_records",
        "provider dispatch/submission and task/billing receipts",
        "delivery RPCs and validated provider URL constraints"
      ],
      "blocksWhen": [
        "task, receipt or financial evidence would be removed",
        "delivery owner, ACL, predicate or constraint semantics differ from the release contract"
      ]
    },
    {
      "forwardMigration": "supabase/migrations/20261012011000_h3_provider_delivery.sql",
      "mode": "forward-repair-only-after-activation",
      "preserves": [
        "image_generation_requests",
        "autodl_h3_jobs",
        "autodl_h3_settlements",
        "video_tasks",
        "wallet_operations",
        "cash_transactions",
        "revenue_records",
        "provider dispatch/submission and task/billing receipts",
        "delivery RPCs and validated provider URL constraints"
      ],
      "blocksWhen": [
        "task, receipt or financial evidence would be removed",
        "delivery owner, ACL, predicate or constraint semantics differ from the release contract"
      ]
    },
    {
      "forwardMigration": "supabase/migrations/20261012012000_image_ephemeral_delivery.sql",
      "mode": "forward-repair-only-after-activation",
      "preserves": [
        "image_generation_requests",
        "autodl_h3_jobs",
        "autodl_h3_settlements",
        "video_tasks",
        "wallet_operations",
        "cash_transactions",
        "revenue_records",
        "provider dispatch/submission and task/billing receipts",
        "delivery RPCs and validated provider URL constraints"
      ],
      "blocksWhen": [
        "task, receipt or financial evidence would be removed",
        "delivery owner, ACL, predicate or constraint semantics differ from the release contract"
      ]
    },
    {
      "forwardMigration": "supabase/migrations/20261012013000_image_model_validation_receipt_publication.sql",
      "mode": "forward-repair-only-after-activation",
      "preserves": [
        "image_generation_requests immutable response and delivery_asset_id",
        "image_model_validations publication evidence",
        "user_files independent publication artifacts",
        "wallet_operations",
        "wallet_ledger_entries",
        "cash_transactions",
        "revenue_records",
        "publish_image_model_validation_receipt"
      ],
      "blocksWhen": [
        "original generation receipt, publication or financial evidence would be removed",
        "publication owner, ACL or CAS semantics differ from the release contract"
      ]
    },
    {
      "forwardMigration": "supabase/migrations/20261030080000_gaorui_provider_asset_operations.sql",
      "mode": "forward-repair-only-after-activation",
      "preserves": [
        "gaorui_provider_asset_operations unique scope and original operation receipts",
        "video_tasks.provider_asset_preparation owner-linked asset state",
        "video generation snapshots and provider receipts",
        "wallet and cash transaction records"
      ],
      "blocksWhen": [
        "asset operation history or unknown submission evidence would be removed",
        "RLS owner or service-only RPC permissions differ from reviewed contract"
      ]
    },
    {
      "forwardMigration": "supabase/migrations/20270101050000_feishu_business_bridge.sql",
      "mode": "forward-repair-only-after-activation",
      "preserves": [
        "existing website users and wallet transactions",
        "Feishu bindings, owner-linked export receipts and audit history"
      ],
      "blocksWhen": [
        "old bindings or export receipts would be removed",
        "per-user authorization or RLS differs from reviewed contract"
      ]
    }
  ],
  "referenceDataChecks": [
    {
      "id": "service-role-runtime",
      "mode": "protected-env-presence-and-service-role-openapi-probe",
      "requiredBeforeActivation": true
    },
    {
      "id": "voice-active-price",
      "mode": "separate-read-only-row-probe",
      "requiredBeforeActivation": true
    },
    {
      "id": "manju-production-active-release",
      "mode": "separate-read-only-row-probe",
      "requiredBeforeActivation": true
    },
    {
      "id": "manju-native-storage-state",
      "mode": "separate-read-only-row-probe",
      "requiredBeforeActivation": true
    },
    {
      "id": "active-video-model-current-protocol-health",
      "mode": "separate-read-only-row-probe",
      "protocolVersion": "video-channel-health.v2",
      "requiredBeforeActivation": true
    }
  ],
  "conditionalTables": [
    {
      "name": "autodl_h3_settlements",
      "condition": "legacy-h3-settlement-compatibility-enabled"
    }
  ]
} as const;

export default DATABASE_CONTRACT_SOURCE;

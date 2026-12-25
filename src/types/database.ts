export type WorkoutType = "gym" | "swim";

export type GymSet = {
  weight: number;
  reps: number;
};

export type PlanExercise = {
  exercise_name: string;
  target_sets: number;
  target_reps_min: number;
  target_reps_max: number;
  last_weight: number;
};

export type SwimBlockPhase = "warmup" | "main" | "cooldown";

export type SwimBlockSource = "own" | "curated" | "generator_seed";

export type ChatRole = "system" | "user" | "assistant" | "tool";

export type ExpenseKind = "expense" | "income" | "withdrawal" | "transfer";

export type ExpenseSource = "manual" | "money_manager" | "bank_sber" | "agent";

/** Признак, по которому правило автокатегоризации узнаёт операцию. */
export type ExpenseRuleMatchType = "merchant" | "mcc" | "bank_category" | "description";

/** Откуда взялось правило: выбор пользователя, подсказка модели, вывод из истории. */
export type ExpenseRuleOrigin = "manual" | "llm" | "learned";

export type NearbyEventSource = "kudago" | "web";

export type JobSource =
  | "employer"
  | "greenhouse"
  | "lever"
  | "workday"
  | "rigzone"
  | "remotive"
  | "remoteok"
  | "web";

export type JobApplicationStatus =
  | "new"
  | "reviewed"
  | "applied"
  | "interview"
  | "offer"
  | "rejected";

export type TripPlanStatus = "draft" | "confirmed" | "completed" | "cancelled";

export type TravelBookingKind = "flight" | "hotel" | "tour" | "cruise" | "other";

export type TravelBookingStatus = "draft" | "held" | "booked" | "cancelled";

export type ToolCallDescriptor = {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
};

export interface Database {
  public: {
    Tables: {
      users: {
        Row: {
          id: string;
          telegram_id: number | null;
          weight: number | null;
          height: number | null;
          age: number | null;
          gender: "male" | "female" | null;
          activity_level: number | null;
          body_fat_pct: number | null;
          /** Что есть из снаряжения; NULL = не использовать фильтр при сборке */
          swim_equipment: string[] | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Omit<Database["public"]["Tables"]["users"]["Row"], "id" | "created_at" | "updated_at">;
        Update: Partial<Database["public"]["Tables"]["users"]["Insert"]>;
        Relationships: [];
      };
      workouts: {
        Row: {
          id: string;
          user_id: string;
          date: string;
          type: WorkoutType;
          body_weight: number | null;
          total_tonnage: number | null;
          total_distance: number | null;
          calories_estimated: number | null;
          duration_minutes: number | null;
          notes: string | null;
          status: "active" | "completed";
          created_at: string;
          deleted_at: string | null;
          deleted_reason: string | null;
        };
        Insert: Omit<
          Database["public"]["Tables"]["workouts"]["Row"],
          | "id"
          | "created_at"
          | "deleted_at"
          | "deleted_reason"
          | "status"
          | "duration_minutes"
        > & {
          status?: "active" | "completed";
          deleted_at?: string | null;
          deleted_reason?: string | null;
          duration_minutes?: number | null;
        };
        Update: Partial<Database["public"]["Tables"]["workouts"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "workouts_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      gym_exercises: {
        Row: {
          id: string;
          workout_id: string;
          exercise_name: string;
          order_index: number;
          sets: GymSet[];
          tonnage: number;
        };
        Insert: Omit<Database["public"]["Tables"]["gym_exercises"]["Row"], "id">;
        Update: Partial<Database["public"]["Tables"]["gym_exercises"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "gym_exercises_workout_id_fkey";
            columns: ["workout_id"];
            isOneToOne: false;
            referencedRelation: "workouts";
            referencedColumns: ["id"];
          },
        ];
      };
      gym_presets: {
        Row: {
          user_id: string;
          slot: number;
          label: string;
          exercises: { name: string; sets: GymSet[] }[];
          updated_at: string;
        };
        Insert: {
          user_id: string;
          slot: number;
          label?: string;
          exercises?: { name: string; sets: GymSet[] }[];
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["gym_presets"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "gym_presets_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      swim_series: {
        Row: {
          id: string;
          workout_id: string;
          order_index: number;
          distance: number;
          description: string;
        };
        Insert: Omit<Database["public"]["Tables"]["swim_series"]["Row"], "id">;
        Update: Partial<Database["public"]["Tables"]["swim_series"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "swim_series_workout_id_fkey";
            columns: ["workout_id"];
            isOneToOne: false;
            referencedRelation: "workouts";
            referencedColumns: ["id"];
          },
        ];
      };
      swim_block_template: {
        Row: {
          id: string;
          user_id: string | null;
          slug: string;
          goal_tags: string[];
          equipment_tags: string[];
          phase: SwimBlockPhase;
          nominal_distance_m: number;
          min_m: number;
          max_m: number;
          scale_mode: string;
          body_text: string;
          source: SwimBlockSource;
          source_note: string | null;
          active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: Omit<
          {
            id: string;
            user_id: string | null;
            slug: string;
            goal_tags: string[];
            equipment_tags?: string[];
            phase: SwimBlockPhase;
            nominal_distance_m: number;
            min_m: number;
            max_m: number;
            scale_mode: string;
            body_text: string;
            source: SwimBlockSource;
            source_note: string | null;
            active: boolean;
            created_at: string;
            updated_at: string;
          },
          "id" | "created_at" | "updated_at"
        > & {
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<{
          id: string;
          user_id: string | null;
          slug: string;
          goal_tags: string[];
          equipment_tags: string[];
          phase: SwimBlockPhase;
          nominal_distance_m: number;
          min_m: number;
          max_m: number;
          scale_mode: string;
          body_text: string;
          source: SwimBlockSource;
          source_note: string | null;
          active: boolean;
          created_at: string;
          updated_at: string;
        }>;
        Relationships: [
          {
            foreignKeyName: "swim_block_template_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      workout_plans: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          day_of_week: number;
          exercises: PlanExercise[];
          created_at: string;
          updated_at: string;
        };
        Insert: Omit<Database["public"]["Tables"]["workout_plans"]["Row"], "id" | "created_at" | "updated_at">;
        Update: Partial<Database["public"]["Tables"]["workout_plans"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "workout_plans_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      chat_messages: {
        Row: {
          id: string;
          user_id: string;
          conversation_id: string;
          role: ChatRole;
          content: string;
          tool_calls: ToolCallDescriptor[] | null;
          tool_call_id: string | null;
          tool_name: string | null;
          embedding: number[] | null;
          created_at: string;
        };
        Insert: Omit<Database["public"]["Tables"]["chat_messages"]["Row"], "id" | "created_at"> & {
          embedding?: number[] | null;
        };
        Update: Partial<Database["public"]["Tables"]["chat_messages"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "chat_messages_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      expense_accounts: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          currency: string;
          is_archived: boolean;
          created_at: string;
        };
        Insert: Omit<
          Database["public"]["Tables"]["expense_accounts"]["Row"],
          "id" | "created_at"
        > & {
          currency?: string;
          is_archived?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["expense_accounts"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "expense_accounts_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      expense_categories: {
        Row: {
          id: string;
          user_id: string;
          parent_id: string | null;
          name: string;
          kind: ExpenseKind;
          is_archived: boolean;
          created_at: string;
        };
        Insert: Omit<
          Database["public"]["Tables"]["expense_categories"]["Row"],
          "id" | "created_at"
        > & {
          is_archived?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["expense_categories"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "expense_categories_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expense_categories_parent_id_fkey";
            columns: ["parent_id"];
            isOneToOne: false;
            referencedRelation: "expense_categories";
            referencedColumns: ["id"];
          },
        ];
      };
      expense_transactions: {
        Row: {
          id: string;
          user_id: string;
          occurred_at: string;
          posted_at: string | null;
          account_id: string;
          category_id: string | null;
          kind: ExpenseKind;
          amount: number;
          currency: string;
          description: string | null;
          merchant: string | null;
          mcc: string | null;
          source: ExpenseSource;
          external_id: string | null;
          linked_transaction_id: string | null;
          raw: Record<string, unknown> | null;
          pending: boolean;
          deleted_at: string | null;
          deleted_reason: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Omit<
          Database["public"]["Tables"]["expense_transactions"]["Row"],
          "id" | "created_at" | "updated_at"
        > & {
          posted_at?: string | null;
          currency?: string;
          description?: string | null;
          merchant?: string | null;
          mcc?: string | null;
          external_id?: string | null;
          linked_transaction_id?: string | null;
          raw?: Record<string, unknown> | null;
          pending?: boolean;
          deleted_at?: string | null;
          deleted_reason?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["expense_transactions"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "expense_transactions_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expense_transactions_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: false;
            referencedRelation: "expense_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expense_transactions_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "expense_categories";
            referencedColumns: ["id"];
          },
        ];
      };
      expense_category_rules: {
        Row: {
          id: string;
          user_id: string;
          match_type: ExpenseRuleMatchType;
          pattern: string;
          kind: ExpenseKind;
          category_id: string;
          priority: number;
          origin: ExpenseRuleOrigin;
          hits: number;
          created_at: string;
          updated_at: string;
        };
        Insert: Omit<
          Database["public"]["Tables"]["expense_category_rules"]["Row"],
          "id" | "created_at" | "updated_at"
        > & {
          priority?: number;
          origin?: ExpenseRuleOrigin;
          hits?: number;
        };
        Update: Partial<Database["public"]["Tables"]["expense_category_rules"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "expense_category_rules_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expense_category_rules_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "expense_categories";
            referencedColumns: ["id"];
          },
        ];
      };
      expense_imports: {
        Row: {
          id: string;
          user_id: string;
          source: string;
          file_name: string | null;
          period_from: string | null;
          period_to: string | null;
          rows_total: number;
          rows_inserted: number;
          rows_skipped: number;
          notes: string | null;
          created_at: string;
        };
        Insert: Omit<
          Database["public"]["Tables"]["expense_imports"]["Row"],
          "id" | "created_at"
        > & {
          file_name?: string | null;
          period_from?: string | null;
          period_to?: string | null;
          rows_total?: number;
          rows_inserted?: number;
          rows_skipped?: number;
          notes?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["expense_imports"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "expense_imports_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      user_context: {
        Row: {
          id: string;
          user_id: string;
          key: string;
          value: string;
          source: string | null;
          embedding: number[] | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Omit<Database["public"]["Tables"]["user_context"]["Row"], "id" | "created_at" | "updated_at"> & {
          embedding?: number[] | null;
        };
        Update: Partial<Database["public"]["Tables"]["user_context"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "user_context_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      integration_oauth_tokens: {
        Row: {
          id: string;
          user_id: string;
          provider: string;
          access_token: string | null;
          refresh_token: string;
          expires_at: string | null;
          scope: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Omit<
          Database["public"]["Tables"]["integration_oauth_tokens"]["Row"],
          "id" | "created_at" | "updated_at"
        > & {
          provider?: string;
          access_token?: string | null;
          expires_at?: string | null;
          scope?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["integration_oauth_tokens"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "integration_oauth_tokens_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      device_activity_sessions: {
        Row: {
          id: string;
          user_id: string;
          source: "huawei";
          external_id: string;
          started_at: string;
          ended_at: string | null;
          activity_type_raw: string | null;
          activity_type_mapped: "gym" | "swim" | "other" | null;
          calories_device: number | null;
          avg_heart_rate: number | null;
          duration_seconds: number | null;
          payload: Record<string, unknown> | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Omit<
          Database["public"]["Tables"]["device_activity_sessions"]["Row"],
          "id" | "created_at" | "updated_at"
        > & {
          ended_at?: string | null;
          activity_type_raw?: string | null;
          activity_type_mapped?: "gym" | "swim" | "other" | null;
          calories_device?: number | null;
          avg_heart_rate?: number | null;
          duration_seconds?: number | null;
          payload?: Record<string, unknown> | null;
        };
        Update: Partial<Database["public"]["Tables"]["device_activity_sessions"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "device_activity_sessions_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      workout_device_links: {
        Row: {
          id: string;
          workout_id: string;
          device_session_id: string;
          match_method: "auto" | "manual";
          confidence: number | null;
          created_at: string;
        };
        Insert: Omit<
          Database["public"]["Tables"]["workout_device_links"]["Row"],
          "id" | "created_at"
        > & {
          confidence?: number | null;
        };
        Update: Partial<Database["public"]["Tables"]["workout_device_links"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "workout_device_links_workout_id_fkey";
            columns: ["workout_id"];
            isOneToOne: false;
            referencedRelation: "workouts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "workout_device_links_device_session_id_fkey";
            columns: ["device_session_id"];
            isOneToOne: false;
            referencedRelation: "device_activity_sessions";
            referencedColumns: ["id"];
          },
        ];
      };
      kids: {
        Row: {
          id: "boy" | "girl";
          label: string;
          max_chat_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: "boy" | "girl";
          label: string;
          max_chat_id?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["kids"]["Insert"]>;
        Relationships: [];
      };
      kid_lessons: {
        Row: {
          id: string;
          child_id: "boy" | "girl";
          weekday: number;
          start_time: string;
          end_time: string;
          subject: string;
          room: string | null;
          created_at: string;
        };
        Insert: Omit<Database["public"]["Tables"]["kid_lessons"]["Row"], "id" | "created_at"> & {
          id?: string;
          room?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["kid_lessons"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "kid_lessons_child_id_fkey";
            columns: ["child_id"];
            isOneToOne: false;
            referencedRelation: "kids";
            referencedColumns: ["id"];
          },
        ];
      };
      kid_activities: {
        Row: {
          id: string;
          child_id: "boy" | "girl";
          weekday: number | null;
          on_date: string | null;
          start_time: string;
          end_time: string;
          title: string;
          place: string | null;
          created_at: string;
        };
        Insert: Omit<Database["public"]["Tables"]["kid_activities"]["Row"], "id" | "created_at"> & {
          id?: string;
          weekday?: number | null;
          on_date?: string | null;
          place?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["kid_activities"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "kid_activities_child_id_fkey";
            columns: ["child_id"];
            isOneToOne: false;
            referencedRelation: "kids";
            referencedColumns: ["id"];
          },
        ];
      };
      kid_homework: {
        Row: {
          id: string;
          child_id: "boy" | "girl";
          subject: string;
          title: string;
          due_date: string;
          done: boolean;
          created_at: string;
        };
        Insert: Omit<Database["public"]["Tables"]["kid_homework"]["Row"], "id" | "created_at" | "done"> & {
          id?: string;
          done?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["kid_homework"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "kid_homework_child_id_fkey";
            columns: ["child_id"];
            isOneToOne: false;
            referencedRelation: "kids";
            referencedColumns: ["id"];
          },
        ];
      };
      kid_grades: {
        Row: {
          id: string;
          child_id: "boy" | "girl";
          subject: string;
          value: string;
          graded_on: string;
          comment: string | null;
          created_at: string;
        };
        Insert: Omit<Database["public"]["Tables"]["kid_grades"]["Row"], "id" | "created_at"> & {
          id?: string;
          comment?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["kid_grades"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "kid_grades_child_id_fkey";
            columns: ["child_id"];
            isOneToOne: false;
            referencedRelation: "kids";
            referencedColumns: ["id"];
          },
        ];
      };
      kid_chat_messages: {
        Row: {
          id: string;
          child_id: "boy" | "girl";
          max_chat_id: string;
          message_id: string;
          from_id: string | null;
          from_name: string;
          body: string;
          sent_at: string;
          status: "edited" | "removed" | null;
          raw: Record<string, unknown> | null;
          created_at: string;
        };
        Insert: Omit<Database["public"]["Tables"]["kid_chat_messages"]["Row"], "id" | "created_at"> & {
          id?: string;
          from_id?: string | null;
          from_name?: string;
          body?: string;
          status?: "edited" | "removed" | null;
          raw?: Record<string, unknown> | null;
        };
        Update: Partial<Database["public"]["Tables"]["kid_chat_messages"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "kid_chat_messages_child_id_fkey";
            columns: ["child_id"];
            isOneToOne: false;
            referencedRelation: "kids";
            referencedColumns: ["id"];
          },
        ];
      };
      kid_max_session: {
        Row: {
          id: number;
          device_id: string | null;
          login_token: string | null;
          mobile_device_id: string | null;
          mt_instance_id: string | null;
          mobile_login_token: string | null;
          sms_token: string | null;
          owner_name: string | null;
          telegram_chat_id: string | null;
          last_notified_at: string | null;
          updated_at: string;
        };
        Insert: {
          id?: number;
          device_id?: string | null;
          login_token?: string | null;
          mobile_device_id?: string | null;
          mt_instance_id?: string | null;
          mobile_login_token?: string | null;
          sms_token?: string | null;
          owner_name?: string | null;
          telegram_chat_id?: string | null;
          last_notified_at?: string | null;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["kid_max_session"]["Insert"]>;
        Relationships: [];
      };
      kid_chat_attachments: {
        Row: {
          id: string;
          message_id: string;
          kind: "photo" | "file" | "other";
          name: string;
          storage_path: string | null;
          created_at: string;
        };
        Insert: Omit<Database["public"]["Tables"]["kid_chat_attachments"]["Row"], "id" | "created_at"> & {
          id?: string;
          storage_path?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["kid_chat_attachments"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "kid_chat_attachments_message_id_fkey";
            columns: ["message_id"];
            isOneToOne: false;
            referencedRelation: "kid_chat_messages";
            referencedColumns: ["id"];
          },
        ];
      };
      nutrition_settings: {
        Row: {
          user_id: string;
          protein_g_per_kg: number;
          carbs_g_per_kg: number;
          fat_floor_g_per_kg: number;
          deficit_kcal_min: number;
          deficit_kcal_max: number;
          kcal_override: number | null;
          protein_g_override: number | null;
          carbs_g_override: number | null;
          fat_g_override: number | null;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          protein_g_per_kg?: number;
          carbs_g_per_kg?: number;
          fat_floor_g_per_kg?: number;
          deficit_kcal_min?: number;
          deficit_kcal_max?: number;
          kcal_override?: number | null;
          protein_g_override?: number | null;
          carbs_g_override?: number | null;
          fat_g_override?: number | null;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["nutrition_settings"]["Insert"]>;
        Relationships: [];
      };
      food_products: {
        Row: {
          id: string;
          user_id: string;
          source: "manual" | "magnit" | "yarche";
          external_id: string | null;
          name: string;
          kcal_per_100: number;
          protein_per_100: number;
          fat_per_100: number;
          carbs_per_100: number;
          package_grams: number | null;
          url: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          source: "manual" | "magnit" | "yarche";
          external_id?: string | null;
          name: string;
          kcal_per_100: number;
          protein_per_100: number;
          fat_per_100: number;
          carbs_per_100: number;
          package_grams?: number | null;
          url?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["food_products"]["Insert"]>;
        Relationships: [];
      };
      dishes: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          cooked_weight_g: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          cooked_weight_g: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["dishes"]["Insert"]>;
        Relationships: [];
      };
      dish_ingredients: {
        Row: {
          id: string;
          dish_id: string;
          food_product_id: string;
          grams: number;
          sort_order: number;
        };
        Insert: {
          id?: string;
          dish_id: string;
          food_product_id: string;
          grams: number;
          sort_order?: number;
        };
        Update: Partial<Database["public"]["Tables"]["dish_ingredients"]["Insert"]>;
        Relationships: [];
      };
      food_log_entries: {
        Row: {
          id: string;
          user_id: string;
          eaten_on: string;
          slot: "breakfast" | "lunch" | "dinner" | "snack";
          food_product_id: string | null;
          dish_id: string | null;
          label: string;
          grams: number | null;
          kcal: number;
          protein_g: number;
          fat_g: number;
          carbs_g: number;
          created_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          eaten_on: string;
          slot: "breakfast" | "lunch" | "dinner" | "snack";
          food_product_id?: string | null;
          dish_id?: string | null;
          label: string;
          grams?: number | null;
          kcal: number;
          protein_g?: number;
          fat_g?: number;
          carbs_g?: number;
          created_at?: string;
          deleted_at?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["food_log_entries"]["Insert"]>;
        Relationships: [];
      };
      weight_logs: {
        Row: {
          id: string;
          user_id: string;
          weighed_on: string;
          kg: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          weighed_on: string;
          kg: number;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["weight_logs"]["Insert"]>;
        Relationships: [];
      };
      nearby_settings: {
        Row: {
          user_id: string;
          city_slug: string | null;
          city_label: string | null;
          horizon_days: number;
          last_digest: string | null;
          refreshed_at: string | null;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          city_slug?: string | null;
          city_label?: string | null;
          horizon_days?: number;
          last_digest?: string | null;
          refreshed_at?: string | null;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["nearby_settings"]["Insert"]>;
        Relationships: [];
      };
      nearby_interests: {
        Row: {
          id: string;
          user_id: string;
          label: string;
          enabled: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          label: string;
          enabled?: boolean;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["nearby_interests"]["Insert"]>;
        Relationships: [];
      };
      nearby_events: {
        Row: {
          id: string;
          user_id: string;
          external_key: string;
          source: NearbyEventSource;
          title: string;
          url: string;
          starts_on: string | null;
          place: string | null;
          snippet: string | null;
          why: string | null;
          score: number;
          interest_label: string | null;
          hidden: boolean;
          fetched_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          external_key: string;
          source: NearbyEventSource;
          title: string;
          url: string;
          starts_on?: string | null;
          place?: string | null;
          snippet?: string | null;
          why?: string | null;
          score?: number;
          interest_label?: string | null;
          hidden?: boolean;
          fetched_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["nearby_events"]["Insert"]>;
        Relationships: [];
      };
      trip_plans: {
        Row: {
          id: string;
          user_id: string;
          title: string;
          destination: string;
          start_date: string | null;
          end_date: string | null;
          budget_rub: number | null;
          travelers_count: number;
          plan_data: Record<string, unknown>;
          status: TripPlanStatus;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          title: string;
          destination: string;
          start_date?: string | null;
          end_date?: string | null;
          budget_rub?: number | null;
          travelers_count?: number;
          plan_data?: Record<string, unknown>;
          status?: TripPlanStatus;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["trip_plans"]["Insert"]>;
        Relationships: [];
      };
      travel_bookings: {
        Row: {
          id: string;
          user_id: string;
          trip_plan_id: string | null;
          kind: TravelBookingKind;
          title: string;
          provider: string | null;
          external_ref: string | null;
          status: TravelBookingStatus;
          price_rub: number | null;
          currency: string;
          starts_at: string | null;
          ends_at: string | null;
          url: string | null;
          payload: Record<string, unknown>;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          trip_plan_id?: string | null;
          kind: TravelBookingKind;
          title: string;
          provider?: string | null;
          external_ref?: string | null;
          status?: TravelBookingStatus;
          price_rub?: number | null;
          currency?: string;
          starts_at?: string | null;
          ends_at?: string | null;
          url?: string | null;
          payload?: Record<string, unknown>;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["travel_bookings"]["Insert"]>;
        Relationships: [];
      };
      fare_watches: {
        Row: {
          id: string;
          user_id: string;
          origin_label: string;
          destination_label: string;
          origin_iata: string;
          destination_iata: string;
          one_way: boolean;
          horizon_months: number;
          price_cap_rub: number | null;
          last_alert_out_rub: number | null;
          last_alert_back_rub: number | null;
          last_alert_round_rub: number | null;
          last_alert_cap_key: string | null;
          active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          origin_label: string;
          destination_label: string;
          origin_iata: string;
          destination_iata: string;
          one_way?: boolean;
          horizon_months?: number;
          price_cap_rub?: number | null;
          last_alert_out_rub?: number | null;
          last_alert_back_rub?: number | null;
          last_alert_round_rub?: number | null;
          last_alert_cap_key?: string | null;
          active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["fare_watches"]["Insert"]>;
        Relationships: [];
      };
      fare_snapshots: {
        Row: {
          id: string;
          user_id: string;
          watch_id: string;
          observed_on: string;
          depart_date: string;
          return_date: string | null;
          stay_weeks: number;
          leg: string;
          pair_key: string;
          out_price_rub: number | null;
          back_price_rub: number | null;
          whole_price_rub: number | null;
          price_rub: number;
          transfers: number | null;
          is_direct: boolean;
          airline: string | null;
          found_at: string | null;
          url: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          watch_id: string;
          observed_on: string;
          depart_date: string;
          return_date?: string | null;
          stay_weeks?: number;
          leg?: string;
          pair_key: string;
          out_price_rub?: number | null;
          back_price_rub?: number | null;
          whole_price_rub?: number | null;
          price_rub: number;
          transfers?: number | null;
          is_direct?: boolean;
          airline?: string | null;
          found_at?: string | null;
          url?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["fare_snapshots"]["Insert"]>;
        Relationships: [];
      };
      job_search_settings: {
        Row: {
          user_id: string;
          profile_summary: string | null;
          days_back: number;
          remote_only: boolean;
          employer_boards: unknown;
          last_digest: string | null;
          last_notes: string | null;
          collected_count: number;
          ranked_count: number;
          refreshed_at: string | null;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          profile_summary?: string | null;
          days_back?: number;
          remote_only?: boolean;
          employer_boards?: unknown;
          last_digest?: string | null;
          last_notes?: string | null;
          collected_count?: number;
          ranked_count?: number;
          refreshed_at?: string | null;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["job_search_settings"]["Insert"]>;
        Relationships: [];
      };
      job_applications: {
        Row: {
          id: string;
          user_id: string;
          source: JobSource;
          external_key: string;
          title: string;
          company: string;
          location: string | null;
          url: string;
          description_raw: string | null;
          salary_text: string | null;
          published_at: string | null;
          lane: string | null;
          aggregator_url: string | null;
          match_score: number | null;
          match_why: string | null;
          tailored_cv: string | null;
          cover_letter: string | null;
          tailored_cv_url: string | null;
          status: JobApplicationStatus;
          notes: string | null;
          hidden: boolean;
          description_embedding: number[] | null;
          first_seen_at: string;
          last_seen_at: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          source: JobSource;
          external_key: string;
          title: string;
          company: string;
          location?: string | null;
          url: string;
          description_raw?: string | null;
          salary_text?: string | null;
          published_at?: string | null;
          lane?: string | null;
          aggregator_url?: string | null;
          match_score?: number | null;
          match_why?: string | null;
          tailored_cv?: string | null;
          cover_letter?: string | null;
          tailored_cv_url?: string | null;
          status?: JobApplicationStatus;
          notes?: string | null;
          hidden?: boolean;
          description_embedding?: number[] | null;
          first_seen_at?: string;
          last_seen_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["job_applications"]["Insert"]>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
  };
}

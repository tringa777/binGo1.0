export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      bin_reports: {
        Row: {
          bin_id: string
          created_at: string
          id: string
          reported_by: string | null
          resolved: boolean
          resolved_at: string | null
          status: string
        }
        Insert: {
          bin_id: string
          created_at?: string
          id?: string
          reported_by?: string | null
          resolved?: boolean
          resolved_at?: string | null
          status: string
        }
        Update: {
          bin_id?: string
          created_at?: string
          id?: string
          reported_by?: string | null
          resolved?: boolean
          resolved_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "bin_reports_bin_id_fkey"
            columns: ["bin_id"]
            isOneToOne: false
            referencedRelation: "bins"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bin_reports_reported_by_fkey"
            columns: ["reported_by"]
            isOneToOne: false
            referencedRelation: "display_exp"
            referencedColumns: ["user_id"]
          },
        ]
      }
      bin_deposits: {
        Row: {
          bin_id: string
          created_at: string
          id: string
          items: number
          user_id: string | null
        }
        Insert: {
          bin_id: string
          created_at?: string
          id?: string
          items: number
          user_id?: string | null
        }
        Update: {
          bin_id?: string
          created_at?: string
          id?: string
          items?: number
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bin_deposits_bin_id_fkey"
            columns: ["bin_id"]
            isOneToOne: false
            referencedRelation: "bins"
            referencedColumns: ["id"]
          },
        ]
      }
      bins: {
        Row: {
          capacity_liters: number | null
          fill_percent: number | null
          fill_updated_at: string | null
          is_official: boolean
          kind: string | null
          name: string | null
          created_at: string | null
          created_by: string | null
          current_status: string | null
          id: string
          latitude: number
          longitude: number
          source: string
          status_reported_by: string | null
          status_updated_at: string | null
          updated_at: string | null
        }
        Insert: {
          capacity_liters?: number | null
          fill_percent?: number | null
          fill_updated_at?: string | null
          is_official?: boolean
          kind?: string | null
          name?: string | null
          created_at?: string | null
          created_by?: string | null
          current_status?: string | null
          id: string
          latitude: number
          longitude: number
          source?: string
          status_reported_by?: string | null
          status_updated_at?: string | null
          updated_at?: string | null
        }
        Update: {
          capacity_liters?: number | null
          fill_percent?: number | null
          fill_updated_at?: string | null
          is_official?: boolean
          kind?: string | null
          name?: string | null
          created_at?: string | null
          created_by?: string | null
          current_status?: string | null
          id?: string
          latitude?: number
          longitude?: number
          source?: string
          status_reported_by?: string | null
          status_updated_at?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bins_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "display_exp"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "bins_status_reported_by_fkey"
            columns: ["status_reported_by"]
            isOneToOne: false
            referencedRelation: "display_exp"
            referencedColumns: ["user_id"]
          },
        ]
      }
      capture_records: {
        Row: {
          category: string
          confidence: number
          created_at: string
          id: string
          photo_uri: string | null
          points: number
          user_id: string
        }
        Insert: {
          category: string
          confidence?: number
          created_at?: string
          id?: string
          photo_uri?: string | null
          points?: number
          user_id: string
        }
        Update: {
          category?: string
          confidence?: number
          created_at?: string
          id?: string
          photo_uri?: string | null
          points?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "capture_records_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "display_exp"
            referencedColumns: ["user_id"]
          },
        ]
      }
      leaderboard_scores: {
        Row: {
          display_name: string | null
          id: string
          total_points: number | null
          updated_at: string | null
          user_id: string | null
        }
        Insert: {
          display_name?: string | null
          id?: string
          total_points?: number | null
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          display_name?: string | null
          id?: string
          total_points?: number | null
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "leaderboard_scores_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "display_exp"
            referencedColumns: ["user_id"]
          },
        ]
      }
      mission_claims: {
        Row: {
          category: string
          claimed_at: string
          mission_id: string
          period_key: string
          user_id: string
        }
        Insert: {
          category: string
          claimed_at?: string
          mission_id: string
          period_key: string
          user_id: string
        }
        Update: {
          category?: string
          claimed_at?: string
          mission_id?: string
          period_key?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mission_claims_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "display_exp"
            referencedColumns: ["user_id"]
          },
        ]
      }
    }
    Views: {
      display_exp: {
        Row: {
          display_name: string | null
          ecoxp: number | null
          user_id: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      claim_mission: {
        Args: {
          p_category: string
          p_display_name?: string
          p_mission_id: string
          p_period_key: string
          p_reward_xp: number
        }
        Returns: number
      }
      increment_leaderboard_score: {
        Args: { p_amount: number; p_display_name?: string }
        Returns: number
      }
      upsert_user_xp: {
        Args: { p_display_name: string; p_new_total: number; p_user_id: string }
        Returns: undefined
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const

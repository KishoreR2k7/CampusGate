CREATE DATABASE IF NOT EXISTS campusgate
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE campusgate;

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS campuses (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  city VARCHAR(80) NOT NULL,
  gate_name VARCHAR(120) NOT NULL,
  gate_lat DECIMAL(9,6) NOT NULL,
  gate_lng DECIMAL(9,6) NOT NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_campuses_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS hostel_blocks (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  campus_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(80) NOT NULL,
  access_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_hostel_blocks_campus_name (campus_id, name),
  KEY idx_hostel_blocks_campus_id (campus_id),
  CONSTRAINT fk_hostel_blocks_campus
    FOREIGN KEY (campus_id) REFERENCES campuses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(160) NULL UNIQUE,
  phone VARCHAR(24) NULL UNIQUE,
  password_hash VARCHAR(255) NULL,
  role ENUM('super_admin','ops','warden','gate_staff','student') NOT NULL,
  campus_id BIGINT UNSIGNED NULL,
  hostel_block_id BIGINT UNSIGNED NULL,
  room_no VARCHAR(32) NULL,
  language ENUM('en','ta') NOT NULL DEFAULT 'en',
  status ENUM('active','disabled') NOT NULL DEFAULT 'active',
  verified_student BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_users_campus_id (campus_id),
  KEY idx_users_hostel_block_id (hostel_block_id),
  KEY idx_users_role (role),
  CONSTRAINT fk_users_campus
    FOREIGN KEY (campus_id) REFERENCES campuses(id) ON DELETE SET NULL,
  CONSTRAINT fk_users_hostel_block
    FOREIGN KEY (hostel_block_id) REFERENCES hostel_blocks(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS windows (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  campus_id BIGINT UNSIGNED NOT NULL,
  label VARCHAR(120) NOT NULL,
  day_of_week TINYINT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  cutoff_minutes INT NOT NULL DEFAULT 30,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_windows_campus_label (campus_id, label),
  KEY idx_windows_campus_id (campus_id),
  CONSTRAINT fk_windows_campus
    FOREIGN KEY (campus_id) REFERENCES campuses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS window_instances (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  window_id BIGINT UNSIGNED NOT NULL,
  date DATE NOT NULL,
  status ENUM('open','cutoff','dispatched','closed') NOT NULL DEFAULT 'open',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_window_instances_window_date (window_id, date),
  KEY idx_window_instances_window_id (window_id),
  CONSTRAINT fk_window_instances_window
    FOREIGN KEY (window_id) REFERENCES windows(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS restaurants (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  mcp_restaurant_id VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  cuisine VARCHAR(120) NOT NULL,
  veg_only BOOLEAN NOT NULL DEFAULT FALSE,
  lat DECIMAL(9,6) NOT NULL,
  lng DECIMAL(9,6) NOT NULL,
  avg_prep_min INT NOT NULL DEFAULT 18,
  rating DECIMAL(3,1) NOT NULL DEFAULT 4.3,
  image_url VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS campus_restaurants (
  campus_id BIGINT UNSIGNED NOT NULL,
  restaurant_id BIGINT UNSIGNED NOT NULL,
  approved BOOLEAN NOT NULL DEFAULT TRUE,
  approved_by BIGINT UNSIGNED NULL,
  approved_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (campus_id, restaurant_id),
  KEY idx_campus_restaurants_restaurant_id (restaurant_id),
  KEY idx_campus_restaurants_approved_by (approved_by),
  CONSTRAINT fk_campus_restaurants_campus
    FOREIGN KEY (campus_id) REFERENCES campuses(id) ON DELETE CASCADE,
  CONSTRAINT fk_campus_restaurants_restaurant
    FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE,
  CONSTRAINT fk_campus_restaurants_approved_by
    FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS menu_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  restaurant_id BIGINT UNSIGNED NOT NULL,
  mcp_item_id VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(140) NOT NULL,
  price DECIMAL(8,2) NOT NULL,
  is_veg BOOLEAN NOT NULL DEFAULT TRUE,
  category VARCHAR(80) NOT NULL,
  available BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_menu_items_restaurant_id (restaurant_id),
  CONSTRAINT fk_menu_items_restaurant
    FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS squads (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  campus_id BIGINT UNSIGNED NOT NULL,
  owner_id BIGINT UNSIGNED NOT NULL,
  window_instance_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(100) NOT NULL,
  invite_code VARCHAR(24) NOT NULL UNIQUE,
  lock_at DATETIME NULL,
  status ENUM('open','locked','paid','submitted','cancelled') NOT NULL DEFAULT 'open',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_squads_campus_id (campus_id),
  KEY idx_squads_owner_id (owner_id),
  KEY idx_squads_window_instance_id (window_instance_id),
  CONSTRAINT fk_squads_campus
    FOREIGN KEY (campus_id) REFERENCES campuses(id) ON DELETE CASCADE,
  CONSTRAINT fk_squads_owner
    FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_squads_window_instance
    FOREIGN KEY (window_instance_id) REFERENCES window_instances(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS squad_members (
  squad_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  draft_items_json JSON NULL,
  joined_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (squad_id, user_id),
  KEY idx_squad_members_user_id (user_id),
  CONSTRAINT fk_squad_members_squad
    FOREIGN KEY (squad_id) REFERENCES squads(id) ON DELETE CASCADE,
  CONSTRAINT fk_squad_members_user
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS orders (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  campus_id BIGINT UNSIGNED NOT NULL,
  window_instance_id BIGINT UNSIGNED NULL,
  squad_id BIGINT UNSIGNED NULL,
  mode ENUM('window','combo_run','normal') NOT NULL,
  status ENUM('pending_payment','paid','batched','picked_up','at_gate','collected','uncollected','cancelled','fallback') NOT NULL DEFAULT 'pending_payment',
  subtotal DECIMAL(10,2) NOT NULL,
  delivery_fee DECIMAL(8,2) NOT NULL DEFAULT 0.00,
  platform_fee DECIMAL(8,2) NOT NULL DEFAULT 14.90,
  discount DECIMAL(8,2) NOT NULL DEFAULT 0.00,
  total DECIMAL(10,2) NOT NULL,
  otp CHAR(6) NOT NULL,
  qr_token VARCHAR(512) NOT NULL UNIQUE,
  payment_ref VARCHAR(80) NULL,
  shelf_no VARCHAR(24) NULL,
  otp_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  otp_locked_until DATETIME NULL,
  at_gate_at DATETIME NULL,
  reminded_20m BOOLEAN NOT NULL DEFAULT FALSE,
  rating TINYINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_orders_user_id (user_id),
  KEY idx_orders_campus_id (campus_id),
  KEY idx_orders_squad_id (squad_id),
  KEY idx_orders_window_status (window_instance_id, status),
  CONSTRAINT fk_orders_user
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_orders_campus
    FOREIGN KEY (campus_id) REFERENCES campuses(id) ON DELETE CASCADE,
  CONSTRAINT fk_orders_window_instance
    FOREIGN KEY (window_instance_id) REFERENCES window_instances(id) ON DELETE SET NULL,
  CONSTRAINT fk_orders_squad
    FOREIGN KEY (squad_id) REFERENCES squads(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS order_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT UNSIGNED NOT NULL,
  restaurant_id BIGINT UNSIGNED NOT NULL,
  menu_item_id BIGINT UNSIGNED NOT NULL,
  name_snapshot VARCHAR(140) NOT NULL,
  price_snapshot DECIMAL(8,2) NOT NULL,
  qty INT NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_order_items_order_id (order_id),
  KEY idx_order_items_restaurant_id (restaurant_id),
  KEY idx_order_items_menu_item_id (menu_item_id),
  CONSTRAINT fk_order_items_order
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_order_items_restaurant
    FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE RESTRICT,
  CONSTRAINT fk_order_items_menu_item
    FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS runs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  window_instance_id BIGINT UNSIGNED NOT NULL,
  run_no INT NOT NULL,
  status ENUM('forming','confirmed','picked_up','at_gate','completed','merged','fallback') NOT NULL DEFAULT 'forming',
  parcel_count INT NOT NULL DEFAULT 0,
  restaurant_count INT NOT NULL DEFAULT 0,
  rider_cost DECIMAL(8,2) NOT NULL DEFAULT 100.00,
  route_json JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_runs_window_run_no (window_instance_id, run_no),
  KEY idx_runs_window_instance_id (window_instance_id),
  CONSTRAINT fk_runs_window_instance
    FOREIGN KEY (window_instance_id) REFERENCES window_instances(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS combo_legs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT UNSIGNED NOT NULL,
  restaurant_id BIGINT UNSIGNED NOT NULL,
  run_id BIGINT UNSIGNED NULL,
  ready_by DATETIME NULL,
  prep_start_at DATETIME NULL,
  status ENUM('pending','confirmed','preparing','ready','picked_up','at_gate','collected','cancelled') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_combo_legs_order_id (order_id),
  KEY idx_combo_legs_restaurant_id (restaurant_id),
  KEY idx_combo_legs_run_id (run_id),
  CONSTRAINT fk_combo_legs_order
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_combo_legs_restaurant
    FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE RESTRICT,
  CONSTRAINT fk_combo_legs_run
    FOREIGN KEY (run_id) REFERENCES runs(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS handoffs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT UNSIGNED NOT NULL,
  gate_staff_id BIGINT UNSIGNED NOT NULL,
  method ENUM('otp','qr') NOT NULL,
  shelf_no VARCHAR(24) NULL,
  handed_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_handoffs_order_id (order_id),
  KEY idx_handoffs_gate_staff_id (gate_staff_id),
  CONSTRAINT fk_handoffs_order
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_handoffs_gate_staff
    FOREIGN KEY (gate_staff_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS alerts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  campus_id BIGINT UNSIGNED NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  type ENUM('uncollected','missing_item','underfilled') NOT NULL,
  resolved BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_alerts_campus_id (campus_id),
  KEY idx_alerts_order_id (order_id),
  CONSTRAINT fk_alerts_campus
    FOREIGN KEY (campus_id) REFERENCES campuses(id) ON DELETE CASCADE,
  CONSTRAINT fk_alerts_order
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS economics_config (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  campus_id BIGINT UNSIGNED NULL UNIQUE,
  basket_avg DECIMAL(8,2) NOT NULL DEFAULT 150.00,
  platform_fee_net DECIMAL(8,2) NOT NULL DEFAULT 14.90,
  commission_pct DECIMAL(5,2) NOT NULL DEFAULT 15.00,
  rider_cost_per_run DECIMAL(8,2) NOT NULL DEFAULT 100.00,
  desk_cost_per_order DECIMAL(8,2) NOT NULL DEFAULT 2.50,
  nudge_discount DECIMAL(8,2) NOT NULL DEFAULT 10.00,
  min_parcels_per_run INT NOT NULL DEFAULT 4,
  max_parcels_per_run INT NOT NULL DEFAULT 8,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_economics_config_campus_id (campus_id),
  CONSTRAINT fk_economics_config_campus
    FOREIGN KEY (campus_id) REFERENCES campuses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor_id BIGINT UNSIGNED NULL,
  actor_role VARCHAR(32) NULL,
  action VARCHAR(80) NOT NULL,
  entity VARCHAR(64) NOT NULL,
  entity_id VARCHAR(64) NULL,
  before_json JSON NULL,
  after_json JSON NULL,
  ip VARCHAR(64) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_audit_logs_actor_id (actor_id),
  KEY idx_audit_logs_entity (entity, entity_id),
  CONSTRAINT fk_audit_logs_actor
    FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS mcp_tokens (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  provider VARCHAR(40) NOT NULL UNIQUE DEFAULT 'swiggy_food',
  client_info_json TEXT NULL,
  discovery_json TEXT NULL,
  code_verifier_enc TEXT NULL,
  oauth_state VARCHAR(128) NULL,
  access_token_enc TEXT NULL,
  refresh_token_enc TEXT NULL,
  token_type VARCHAR(32) NULL,
  scope VARCHAR(255) NULL,
  expires_at DATETIME NULL,
  connected_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_mcp_tokens_connected_by (connected_by),
  CONSTRAINT fk_mcp_tokens_user
    FOREIGN KEY (connected_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

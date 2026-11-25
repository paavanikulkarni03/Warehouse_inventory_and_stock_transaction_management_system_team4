-- Warehouse Inventory and Stock Transaction Management System
-- MySQL 8.0 / InnoDB. Review before running against an existing database.
CREATE DATABASE IF NOT EXISTS warehouse_inventory_db;
USE warehouse_inventory_db;

CREATE TABLE Roles (
  role_id INT PRIMARY KEY,
  role_name VARCHAR(40) NOT NULL UNIQUE,
  description VARCHAR(255)
) ENGINE=InnoDB;

CREATE TABLE Users (
  user_id INT PRIMARY KEY AUTO_INCREMENT,
  role_id INT NOT NULL,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  warehouse_id INT NULL,
  CONSTRAINT fk_users_role FOREIGN KEY (role_id) REFERENCES Roles(role_id)
) ENGINE=InnoDB;

CREATE TABLE Products (
  product_id INT PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(180) NOT NULL,
  category VARCHAR(80) NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  reorder_threshold INT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  CHECK (price >= 0),
  CHECK (reorder_threshold >= 0)
) ENGINE=InnoDB;

CREATE TABLE Warehouses (
  warehouse_id INT PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  type VARCHAR(20) NOT NULL,
  latitude DECIMAL(10,7),
  longitude DECIMAL(10,7),
  address VARCHAR(255),
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
) ENGINE=InnoDB;

ALTER TABLE Users
  ADD CONSTRAINT fk_users_warehouse FOREIGN KEY (warehouse_id) REFERENCES Warehouses(warehouse_id);

CREATE TABLE Inventory (
  inventory_id INT PRIMARY KEY AUTO_INCREMENT,
  warehouse_id INT NOT NULL,
  product_id INT NOT NULL,
  total_stock INT NOT NULL DEFAULT 0,
  reserved_stock INT NOT NULL DEFAULT 0,
  quarantined_stock INT NOT NULL DEFAULT 0,
  last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_inventory_warehouse_product (warehouse_id, product_id),
  FOREIGN KEY (warehouse_id) REFERENCES Warehouses(warehouse_id),
  FOREIGN KEY (product_id) REFERENCES Products(product_id),
  CHECK (total_stock >= 0),
  CHECK (reserved_stock >= 0),
  CHECK (quarantined_stock >= 0),
  CHECK (reserved_stock + quarantined_stock <= total_stock)
) ENGINE=InnoDB;

CREATE TABLE Orders (
  order_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  customer_id INT NOT NULL,
  warehouse_id INT NULL,
  order_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  status VARCHAR(30) NOT NULL,
  payment_method VARCHAR(30) NOT NULL DEFAULT 'COD',
  payment_status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
  delivery_address VARCHAR(500) NOT NULL,
  FOREIGN KEY (customer_id) REFERENCES Users(user_id),
  FOREIGN KEY (warehouse_id) REFERENCES Warehouses(warehouse_id)
) ENGINE=InnoDB;

CREATE TABLE Order_Items (
  order_item_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  order_id BIGINT NOT NULL,
  product_id INT NOT NULL,
  quantity INT NOT NULL,
  unit_price DECIMAL(10,2) NOT NULL,
  UNIQUE KEY uq_order_product (order_id, product_id),
  FOREIGN KEY (order_id) REFERENCES Orders(order_id),
  FOREIGN KEY (product_id) REFERENCES Products(product_id),
  CHECK (quantity > 0),
  CHECK (unit_price >= 0)
) ENGINE=InnoDB;

CREATE TABLE Returns (
  return_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  order_item_id BIGINT NOT NULL,
  warehouse_id INT NOT NULL,
  quantity INT NOT NULL,
  condition_status VARCHAR(20) NOT NULL,
  disposition VARCHAR(20) NOT NULL,
  request_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  inspection_date TIMESTAMP NULL,
  status VARCHAR(30) NOT NULL,
  FOREIGN KEY (order_item_id) REFERENCES Order_Items(order_item_id),
  FOREIGN KEY (warehouse_id) REFERENCES Warehouses(warehouse_id),
  CHECK (quantity > 0)
) ENGINE=InnoDB;

CREATE TABLE Reservations (
  reservation_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  order_item_id BIGINT NOT NULL,
  warehouse_id INT NOT NULL,
  quantity INT NOT NULL,
  status VARCHAR(20) NOT NULL,
  reserved_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (order_item_id) REFERENCES Order_Items(order_item_id),
  FOREIGN KEY (warehouse_id) REFERENCES Warehouses(warehouse_id),
  CHECK (quantity > 0)
) ENGINE=InnoDB;

CREATE TABLE Replenishment_Requests (
  request_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  order_item_id BIGINT NOT NULL,
  requesting_warehouse_id INT NOT NULL,
  source_warehouse_id INT NOT NULL,
  quantity INT NOT NULL,
  status VARCHAR(30) NOT NULL,
  requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  deadline_at DATETIME NOT NULL,
  fulfilled_at DATETIME NULL,
  FOREIGN KEY (order_item_id) REFERENCES Order_Items(order_item_id),
  FOREIGN KEY (requesting_warehouse_id) REFERENCES Warehouses(warehouse_id),
  FOREIGN KEY (source_warehouse_id) REFERENCES Warehouses(warehouse_id),
  CHECK (quantity > 0)
) ENGINE=InnoDB;

CREATE TABLE Stock_Transfers (
  transfer_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  source_warehouse_id INT NOT NULL,
  target_warehouse_id INT NOT NULL,
  product_id INT NOT NULL,
  quantity INT NOT NULL,
  status VARCHAR(30) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME NULL,
  FOREIGN KEY (source_warehouse_id) REFERENCES Warehouses(warehouse_id),
  FOREIGN KEY (target_warehouse_id) REFERENCES Warehouses(warehouse_id),
  FOREIGN KEY (product_id) REFERENCES Products(product_id),
  CHECK (quantity > 0),
  CHECK (source_warehouse_id <> target_warehouse_id)
) ENGINE=InnoDB;

CREATE TABLE Audit_Records (
  audit_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  user_id INT NULL,
  action_type VARCHAR(60) NOT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id BIGINT NOT NULL,
  details TEXT,
  timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES Users(user_id)
) ENGINE=InnoDB;

using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestroQR.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class KitchenClosedMessage : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "ClosedMessage",
                table: "Settings",
                type: "character varying(200)",
                maxLength: 200,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ClosedMessage",
                table: "Settings");
        }
    }
}

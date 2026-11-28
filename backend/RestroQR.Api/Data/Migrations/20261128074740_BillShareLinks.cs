using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestroQR.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class BillShareLinks : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "ShareToken",
                table: "Sessions",
                type: "character varying(64)",
                maxLength: 64,
                nullable: false,
                defaultValue: "");

            // Give every existing bill its own random link code before the unique index is created.
            migrationBuilder.Sql("UPDATE \"Sessions\" SET \"ShareToken\" = substr(md5(random()::text || \"Id\"::text || clock_timestamp()::text), 1, 16) WHERE \"ShareToken\" = '';");

            migrationBuilder.CreateIndex(
                name: "IX_Sessions_ShareToken",
                table: "Sessions",
                column: "ShareToken",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Sessions_ShareToken",
                table: "Sessions");

            migrationBuilder.DropColumn(
                name: "ShareToken",
                table: "Sessions");
        }
    }
}
